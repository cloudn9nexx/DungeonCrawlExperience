/**
 * @file
 * @brief The crawler world: major floors as networks of districts and maps.
 *
 * A game's world is generated once, at the start, before any level exists:
 * for each major floor a set of districts laid out on a regional grid, each
 * district made of one or more tactical maps, and connections between maps
 * (streets inside a district; tunnels, roads, waterways and crawlways between
 * neighbouring districts). The district network is a spanning tree plus
 * extra edges, so it has loops and alternate routes; each floor also has an
 * optional dead-end location and several descent stairwells leading to
 * different landing points on the next floor.
 *
 * Every map is stored as a native Dungeon level, but its level number is only
 * a storage address: geography comes from the world record in you.props, and
 * the difficulty used for generation comes from the map's floor and how far
 * it lies from the floor's landing points (dce_gen_place).
 *
 * Each connection has an entrance on both of its maps; going through one puts
 * the crawler on the corresponding entrance at the far end. Descending to a
 * new major floor collapses the previous one: its levels are deleted.
**/

#include "AppHdr.h"

#include "dsystem.h"

#include <algorithm>
#include <queue>

#include "branch.h"
#include "coordit.h"
#include "dungeon.h"
#include "env.h"
#include "files.h"
#include "mapdef.h"
#include "message.h"
#include "act-iter.h"
#include "map-knowledge.h"
#include "monster.h"
#include "mon-explode.h"
#include "mon-death.h"
#include "items.h"
#include "makeitem.h"
#include "item-prop.h"
#include "los.h"
#include "mgen-data.h"
#include "mon-place.h"
#include "mon-util.h"
#include "player.h"
#include "random.h"
#include "state.h"
#include "stringutil.h"
#include "terrain.h"

#define WORLD_KEY       "dce_world"
#define CLOSED_KEY      "dce_closed_floor"   // highest collapsed floor
#define ARRIVE_KEY      "dce_arrive"         // entrance key to arrive at
#define START_LINK      "S"                  // the crawler's arrival shaft

// Major floors open to play in this build. Stairwells to later floors are
// generated and found, but sealed.
#define OPEN_FLOORS     2
#define KNOWN_KEY       "dce_known_links"    // link keys seen or used
#define LVL_LINKS       "dce_links"          // env: entrance key -> position

static const int WORLD_FLOORS = 5;

static bool _world_mode()
{
    return !crawl_state.game_is_arena() && !crawl_state.game_is_sprint()
           && !crawl_state.game_is_tutorial() && !crawl_state.game_is_descent();
}

bool dce_world_game()
{
    return _world_mode() && you.props.exists(WORLD_KEY);
}

static CrawlHashTable &_w()
{
    return you.props[WORLD_KEY].get_table();
}

static const CrawlVector &_wv(const char *key)
{
    return _w()[key].get_vector();
}

int dce_world_map_count()
{
    return dce_world_game() ? _wv("m_floor").size() : 0;
}

int dce_world_floors()
{
    return dce_world_game() ? _w()["nfloors"].get_int() : 0;
}

int dce_world_map(const level_id &lid)
{
    if (!dce_world_game() || lid.branch != BRANCH_DUNGEON)
        return -1;
    const int m = lid.depth - 1;
    return m >= 0 && m < dce_world_map_count() ? m : -1;
}

level_id dce_map_level(int m)
{
    return level_id(BRANCH_DUNGEON, m + 1);
}

int dce_map_floor(int m)
{
    return _wv("m_floor")[m].get_int();
}

string dce_map_district(int m)
{
    return _wv("m_dist")[m].get_string();
}

int dce_map_flags(int m)
{
    return _wv("m_flags")[m].get_int();
}

int dce_map_tier(int m)
{
    return _wv("m_tier")[m].get_int();
}

/// The district instance a map belongs to: floor and district id.
string dce_map_district_key(int m)
{
    return make_stringf("%d:%s", dce_map_floor(m), dce_map_district(m).c_str());
}

int dce_link_count()
{
    return dce_world_game() ? _wv("l_a").size() : 0;
}

void dce_link_ends(int l, int &a, int &b, int &kind)
{
    a = _wv("l_a")[l].get_int();
    b = _wv("l_b")[l].get_int();
    kind = _wv("l_kind")[l].get_int();
}

// ---------------------------------------------------------------------------
// Difficulty for generation: a map's floor and tier, not its storage address
// ---------------------------------------------------------------------------

static bool _raw_place = false;

dce_raw_place_guard::dce_raw_place_guard() : old(_raw_place)
{
    _raw_place = true;
}

dce_raw_place_guard::~dce_raw_place_guard()
{
    _raw_place = old;
}

int dce_world_equiv_depth(const level_id &lid)
{
    const int m = dce_world_map(lid);
    if (m < 0)
        return 0;
    return min(15, 3 * (dce_map_floor(m) - 1) + dce_map_tier(m) + 1);
}

level_id dce_gen_place(const level_id &lid)
{
    if (_raw_place)
        return lid;
    const int eq = dce_world_equiv_depth(lid);
    if (!eq)
        return lid;
    return level_id(BRANCH_DUNGEON, eq);
}

// ---------------------------------------------------------------------------
// World generation
// ---------------------------------------------------------------------------

namespace
{
    struct gmap
    {
        int floor;
        string dist;
        int flags;
        int tier;
        int cx, cy;
    };

    struct glink
    {
        int a, b, kind;
    };
}

static int _terrain_link(const string &a, const string &b)
{
    const int ta = dce_district_terrain(a), tb = dce_district_terrain(b);
    if (a == b)
    {
        switch (ta)
        {
        case TERRAIN_WET:    return LINK_WATERWAY;
        case TERRAIN_BURROW: return LINK_CRAWLWAY;
        case TERRAIN_BUILT:  return LINK_STREET;
        default:             return LINK_TUNNEL;
        }
    }
    if (ta == TERRAIN_WET || tb == TERRAIN_WET)
        return LINK_WATERWAY;
    if (ta == TERRAIN_BUILT && tb == TERRAIN_BUILT)
        return LINK_ROAD;
    if (ta == TERRAIN_BURROW || tb == TERRAIN_BURROW)
        return LINK_CRAWLWAY;
    return LINK_TUNNEL;
}

static vector<int> _distances(const vector<gmap> &maps,
                              const vector<glink> &links,
                              const vector<int> &from)
{
    vector<int> dist(maps.size(), -1);
    queue<int> q;
    for (int s : from)
        dist[s] = 0, q.push(s);
    while (!q.empty())
    {
        const int c = q.front();
        q.pop();
        for (const glink &l : links)
        {
            if (l.kind == LINK_DESCENT)
                continue;
            const int o = l.a == c ? l.b : l.b == c ? l.a : -1;
            if (o >= 0 && dist[o] < 0)
                dist[o] = dist[c] + 1, q.push(o);
        }
    }
    return dist;
}

static int _find(vector<int> &uf, int x)
{
    while (uf[x] != x)
        x = uf[x] = uf[uf[x]];
    return x;
}

void dce_world_create()
{
    if (!_world_mode())
        return;

    vector<gmap> maps;
    vector<glink> links;
    vector<int> pending_descents;     // maps on the floor above with stairwells
    vector<string> previous;

    for (int f = 1; f <= WORLD_FLOORS; ++f)
    {
        // Districts of this floor: not the ones just left behind, if there
        // are enough others; Floor 3 always has the settlement.
        vector<string> pool = dce_districts_for_floor(f);
        shuffle_array(pool);
        // Floor 1 is the whole season: four of its own wild districts, plus
        // a crawler settlement and a scrapyard of salvage and old labs.
        if (f == 1)
        {
            pool.resize(min<size_t>(pool.size(), 4));
            // The crawler lands in one of the floor's own wild districts
            // (pool[0]); the scrapyard's drones and shredders are Floor 2-3
            // ground, so it is always at least one passage on.
            pool.insert(pool.begin() + 1 + random2(pool.size()), "scrapyard");
            pool.insert(pool.begin() + 1 + random2(pool.size()), "settlement");
        }
        stable_partition(pool.begin(), pool.end(), [&](const string &d)
            { return find(previous.begin(), previous.end(), d) == previous.end(); });
        if (f == 3)
        {
            auto it = find(pool.begin(), pool.end(), "settlement");
            if (it != pool.end())
                rotate(pool.begin(), it, it + 1);
        }
        auto want_on = [](int g)
        {
            return g == 1 ? 6 : g >= WORLD_FLOORS ? 3 : g == 4 ? 4 : 5;
        };
        const int want = want_on(f);
        const int n = min((int)pool.size(), want);
        pool.resize(n);
        previous = pool;

        // Regional layout: districts grow as a connected cluster on a 3x3
        // grid of regions; neighbouring regions are where connections run.
        vector<coord_def> cell(n);
        // Floor 1's crawler lands in a corner region, so most of the floor
        // lies beyond its few neighbours.
        cell[0] = f == 1 ? coord_def(random2(2) * 2, random2(2) * 2)
                         : coord_def(random2(3), random2(3));
        for (int k = 1; k < n; ++k)
        {
            vector<coord_def> cand;
            for (int x = 0; x < 3; ++x)
                for (int y = 0; y < 3; ++y)
                {
                    const coord_def c(x, y);
                    bool used = false, adj = false;
                    for (int j = 0; j < k; ++j)
                    {
                        used |= cell[j] == c;
                        adj |= (c - cell[j]).abs() == 1;
                    }
                    if (!used && adj)
                        cand.push_back(c);
                }
            cell[k] = cand[random2(cand.size())];
        }

        // The settlement's raiders and the scrapyard's machines are not next
        // door to where a crawler lands: they lie a district or more on,
        // past ground where a newcomer can find their feet first.
        auto rough = [](const string &d)
        {
            return d == "settlement" || d == "scrapyard";
        };
        if (f == 1)
        {
            for (int k = 1; k < n; ++k)
            {
                if (!rough(pool[k]) || (cell[k] - cell[0]).abs() != 1)
                    continue;
                for (int j = 1; j < n; ++j)
                    if (!rough(pool[j]) && (cell[j] - cell[0]).abs() != 1)
                    {
                        swap(pool[k], pool[j]);
                        break;
                    }
            }
        }

        // Maps of each district, joined by its own streets or tunnels.
        const int first_map = maps.size();
        vector<vector<int>> dmaps(n);
        // The whole world lives in the Dungeon's levels: keep room for this
        // floor's side locations and for every later floor's districts (two
        // maps each, a settlement's two and a side location), so no seed
        // asks for more maps than there are levels.
        auto min_maps = [&](int k)
        {
            return f == 1 || pool[k] == "settlement" ? 2 : 1;
        };
        int room = MAX_BRANCH_DEPTH - (int)maps.size() - (f == 1 ? 2 : 1);
        for (int g = f + 1; g <= WORLD_FLOORS; ++g)
            room -= 2 * want_on(g) + 1;
        for (int k = 0; k < n; ++k)
            room -= min_maps(k);
        for (int k = 0; k < n; ++k)
        {
            int nm = 1 + (x_chance_in_y(2, 3) ? 1 : 0);
            if (pool[k] == "settlement")
                nm = 2;
            else if (f == 1)
                nm = 2 + (one_chance_in(3) ? 1 : 0);
            if (f >= 2 && nm == 2 && one_chance_in(4))
                nm = 3;
            nm = max(min_maps(k), min(nm, min_maps(k) + max(0, room)));
            room -= nm - min_maps(k);
            for (int i = 0; i < nm; ++i)
            {
                dmaps[k].push_back(maps.size());
                maps.push_back({ f, pool[k], 0, 0, cell[k].x, cell[k].y });
                if (i)
                {
                    links.push_back({ dmaps[k][i - 1], dmaps[k][i],
                                      _terrain_link(pool[k], pool[k]) });
                }
            }
            if (nm == 3 && coinflip())
                links.push_back({ dmaps[k][2], dmaps[k][0],
                                  _terrain_link(pool[k], pool[k]) });
            // The neighborhood boss holds one map of its district; the
            // district's other maps are ways around it. Never the map the
            // crawler is dropped into: its boss is one passage on.
            int boss_at = random2(nm);
            if (dmaps[k][boss_at] == 0 && nm > 1)
                boss_at = nm - 1;
            maps[dmaps[k][boss_at]].flags |= WMAP_BOSS;
        }

        // District network: a random spanning tree over neighbouring
        // regions, plus most of the remaining neighbour edges as loops.
        vector<pair<int, int>> edges;
        for (int i = 0; i < n; ++i)
            for (int j = i + 1; j < n; ++j)
                if ((cell[i] - cell[j]).abs() == 1)
                    edges.emplace_back(i, j);
        shuffle_array(edges);
        vector<int> uf(n);
        for (int i = 0; i < n; ++i)
            uf[i] = i;
        vector<pair<int, int>> chosen, spare;
        for (const auto &e : edges)
        {
            const int ra = _find(uf, e.first), rb = _find(uf, e.second);
            if (ra != rb)
                uf[ra] = rb, chosen.push_back(e);
            else
                spare.push_back(e);
        }
        // Loops: every floor has at least two independent ones (Floor 1)
        // or one (later floors). Spare neighbour edges come first; when the
        // regional arrangement has too few, long crawlways join districts
        // two regions apart, under whatever lies between.
        const int want_loops = f == 1 ? 2 : 1;
        int loops = 0;
        for (const auto &e : spare)
            if (loops < want_loops || x_chance_in_y(2, 3))
                chosen.push_back(e), ++loops;
        vector<pair<int, int>> longs;
        for (int i = 0; i < n; ++i)
            for (int j = i + 1; j < n; ++j)
                if ((cell[i] - cell[j]).abs() >= 2)
                    longs.emplace_back(i, j);
        shuffle_array(longs);
        vector<pair<int, int>> long_chosen;
        for (const auto &e : longs)
        {
            if (loops >= want_loops)
                break;
            if (f == 1 && ((e.first == 0 && rough(pool[e.second]))
                           || (e.second == 0 && rough(pool[e.first]))))
            {
                continue;
            }
            long_chosen.push_back(e), ++loops;
        }
        for (const auto &e : chosen)
        {
            const vector<int> &ma = dmaps[e.first], &mb = dmaps[e.second];
            links.push_back({ ma[random2(ma.size())], mb[random2(mb.size())],
                              _terrain_link(pool[e.first], pool[e.second]) });
        }
        for (const auto &e : long_chosen)
        {
            const vector<int> &ma = dmaps[e.first], &mb = dmaps[e.second];
            links.push_back({ ma[random2(ma.size())], mb[random2(mb.size())],
                              LINK_CRAWLWAY });
        }

        // Optional dead ends: side locations off a district. Floor 1 has
        // two; the second is dangerous ground well above its surroundings.
        for (int o = 0; o < (f == 1 ? 2 : 1); ++o)
        {
            const int k = random2(n);
            const int host = dmaps[k][random2(dmaps[k].size())];
            const int opt = maps.size();
            maps.push_back({ f, pool[k], WMAP_OPTIONAL, 0, cell[k].x, cell[k].y });
            links.push_back({ host, opt, _terrain_link(pool[k], pool[k]) });
            dmaps[k].push_back(opt);
        }
        const int last_map = maps.size();

        // A district's boss ground is never one passage from where the
        // crawler is dropped in, when the district has another map for it:
        // the arrival map must have exits that do not run straight into a
        // neighborhood boss.
        if (f == 1)
        {
            // The arrival map always has a passage to another district, so
            // its own district's other maps (and boss) are never the only
            // way on: move one end of an inter-district passage onto it.
            auto district_of = [&](int m)
            {
                for (int k = 0; k < n; ++k)
                    if (find(dmaps[k].begin(), dmaps[k].end(), m) != dmaps[k].end())
                        return k;
                return -1;
            };
            bool out = false;
            for (const glink &l : links)
                if ((l.a == first_map || l.b == first_map)
                    && district_of(l.a) != district_of(l.b))
                {
                    out = true;
                }
            if (!out)
            {
                vector<int> cand;
                for (int i = 0; i < (int)links.size(); ++i)
                {
                    const glink &l = links[i];
                    if (l.kind == LINK_DESCENT || l.a < first_map || l.b < first_map
                        || district_of(l.a) == district_of(l.b))
                    {
                        continue;
                    }
                    if (district_of(l.a) == 0 || district_of(l.b) == 0)
                        cand.push_back(i);
                }
                if (!cand.empty())
                {
                    glink &l = links[cand[random2(cand.size())]];
                    (district_of(l.a) == 0 ? l.a : l.b) = first_map;
                }
            }

            auto next_to_start = [&](int m)
            {
                for (const glink &l : links)
                    if ((l.a == first_map && l.b == m)
                        || (l.b == first_map && l.a == m))
                    {
                        return true;
                    }
                return false;
            };
            for (int k = 0; k < n; ++k)
            {
                int cur = -1;
                vector<int> ok;
                for (int m : dmaps[k])
                {
                    if (maps[m].flags & WMAP_BOSS)
                        cur = m;
                    if (m != first_map && !(maps[m].flags & WMAP_OPTIONAL)
                        && !next_to_start(m))
                    {
                        ok.push_back(m);
                    }
                }
                if (cur < 0 || !next_to_start(cur) || ok.empty())
                    continue;
                maps[cur].flags &= ~WMAP_BOSS;
                maps[ok[random2(ok.size())]].flags |= WMAP_BOSS;
            }
        }

        // A neighborhood boss holds its own ground, not every road: passages
        // between districts end on a district's other maps, and those maps
        // stay joined to each other without crossing the boss's map (a
        // bypass tunnel where the boss sits between them). Every ordinary map
        // of the floor is then reachable without entering boss ground.
        {
            auto district_of = [&](int m)
            {
                for (int k = 0; k < n; ++k)
                    if (find(dmaps[k].begin(), dmaps[k].end(), m) != dmaps[k].end())
                        return k;
                return -1;
            };
            auto ordinary = [&](int m)
            {
                return !(maps[m].flags & (WMAP_BOSS | WMAP_OPTIONAL));
            };
            for (glink &l : links)
            {
                if (l.a < first_map || l.b < first_map || l.kind == LINK_DESCENT)
                    continue;
                const int da = district_of(l.a), db = district_of(l.b);
                if (da < 0 || db < 0 || da == db)
                    continue;
                for (int *end : { &l.a, &l.b })
                {
                    if (ordinary(*end))
                        continue;
                    vector<int> cand;
                    for (int m : dmaps[district_of(*end)])
                        if (ordinary(m))
                            cand.push_back(m);
                    if (!cand.empty())
                        *end = cand[random2(cand.size())];
                }
            }
            for (int k = 0; k < n; ++k)
            {
                vector<int> ord;
                for (int m : dmaps[k])
                    if (ordinary(m))
                        ord.push_back(m);
                if (ord.size() < 2)
                    continue;
                // Components of the district's ordinary maps, by its own
                // passages that avoid boss ground.
                map<int, int> comp;
                for (int m : ord)
                    comp[m] = m;
                bool changed = true;
                while (changed)
                {
                    changed = false;
                    for (const glink &l : links)
                    {
                        if (!comp.count(l.a) || !comp.count(l.b))
                            continue;
                        const int ca = comp[l.a], cb = comp[l.b];
                        if (ca == cb)
                            continue;
                        const int c = min(ca, cb);
                        for (int m : ord)
                            if (comp[m] == ca || comp[m] == cb)
                                comp[m] = c;
                        changed = true;
                    }
                }
                for (size_t i = 1; i < ord.size(); ++i)
                {
                    if (comp[ord[i]] == comp[ord[0]])
                        continue;
                    links.push_back({ ord[0], ord[i],
                                      _terrain_link(pool[k], pool[k]) });
                    const int old = comp[ord[i]];
                    for (int m : ord)
                        if (comp[m] == old)
                            comp[m] = comp[ord[0]];
                }
            }
        }

        // Landing points: the start, or one per stairwell from above, in
        // different districts where possible.
        vector<int> entries;
        if (f == 1)
            entries.push_back(first_map);
        else
        {
            vector<int> used_d;
            for (int src : pending_descents)
            {
                vector<int> cand, fallback;
                for (int m = first_map; m < last_map; ++m)
                {
                    if (maps[m].flags & (WMAP_OPTIONAL | WMAP_ENTRY))
                        continue;
                    fallback.push_back(m);
                    int dk = 0;
                    for (int k = 0; k < n; ++k)
                        if (pool[k] == maps[m].dist)
                            dk = k;
                    if (find(used_d.begin(), used_d.end(), dk) == used_d.end()
                        && !(maps[m].flags & WMAP_BOSS))
                    {
                        cand.push_back(m);
                    }
                }
                const vector<int> &c = cand.empty() ? fallback : cand;
                const int e = c[random2(c.size())];
                for (int k = 0; k < n; ++k)
                    if (pool[k] == maps[e].dist)
                        used_d.push_back(k);
                entries.push_back(e);
                links.push_back({ src, e, LINK_DESCENT });
            }
        }
        for (int e : entries)
            maps[e].flags |= WMAP_ENTRY;

        // How far each map is from the landing points sets its difficulty.
        const vector<int> dist = _distances(maps, links, entries);
        int maxd = 1;
        for (int m = first_map; m < last_map; ++m)
            maxd = max(maxd, dist[m]);
        for (int m = first_map; m < last_map; ++m)
        {
            // Floor 1 spans four tiers; later floors three.
            const int tiers = f == 1 ? 4 : 3;
            maps[m].tier = min(tiers - 1, max(0, dist[m]) * tiers / (maxd + 1));
            if (maps[m].flags & WMAP_OPTIONAL)
                maps[m].tier = min(tiers - 1, maps[m].tier + 1);
        }
        if (f == 1)
        {
            // The second side location is the dangerous one.
            int seen_opt = 0;
            for (int m = first_map; m < last_map; ++m)
                if ((maps[m].flags & WMAP_OPTIONAL) && ++seen_opt == 2)
                    maps[m].tier = 3;
        }

        // Stairwells down: the farthest reachable map, then the farthest in
        // another district. From Floor 2 the first is borough-boss
        // territory; the bottom floor's way on is the Depths entrance.
        vector<int> order;
        for (int m = first_map; m < last_map; ++m)
            if (!(maps[m].flags & (WMAP_OPTIONAL | WMAP_ENTRY)))
                order.push_back(m);
        shuffle_array(order);
        stable_sort(order.begin(), order.end(),
                    [&](int a, int b) { return dist[a] > dist[b]; });
        pending_descents.clear();
        if (!order.empty())
        {
            const int d1 = order[0];
            if (f < WORLD_FLOORS)
            {
                pending_descents.push_back(d1);
                // When the farthest way down lies in boss ground, the other
                // one does not, where the floor allows: one descent route
                // never requires facing a boss.
                int second = -1;
                for (int pass = 0; pass < 2 && second < 0; ++pass)
                    for (int m : order)
                        if (maps[m].dist != maps[d1].dist && dist[m] * 2 >= dist[d1]
                            && (pass || !(maps[d1].flags & WMAP_BOSS)
                                || !(maps[m].flags & WMAP_BOSS)))
                        {
                            second = m;
                            break;
                        }
                if (second >= 0)
                    pending_descents.push_back(second);
                if (f >= 2)
                    maps[d1].flags |= WMAP_BOROUGH;
            }
            else
                maps[d1].flags |= WMAP_DEPTHS | WMAP_PROVINCE;

            // City boss from Floor 3: the far boss territory of another
            // district; defeating it reveals the floor's other major bosses.
            if (f >= 3)
                for (int m : order)
                    if ((maps[m].flags & WMAP_BOSS) && maps[m].dist != maps[d1].dist)
                    {
                        maps[m].flags |= WMAP_CITY;
                        break;
                    }

            // The System's challenge pit, on one ordinary map per floor.
            if (f <= 4)
                maps[order[order.size() / 2]].flags |= WMAP_PIT;
        }
        if (f == 3)
            for (int m = first_map; m < last_map; ++m)
                if (maps[m].dist == "settlement")
                {
                    maps[m].flags |= WMAP_GUILD;
                    break;
                }
    }

    // Record it.
    CrawlHashTable &w = you.props[WORLD_KEY].get_table();
    w["nfloors"] = WORLD_FLOORS;
    you.props[ARRIVE_KEY] = START_LINK;
    CrawlVector &mf = w["m_floor"].new_vector(SV_INT);
    CrawlVector &md = w["m_dist"].new_vector(SV_STR);
    CrawlVector &mg = w["m_flags"].new_vector(SV_INT);
    CrawlVector &mt = w["m_tier"].new_vector(SV_INT);
    CrawlVector &mx = w["m_cx"].new_vector(SV_INT);
    CrawlVector &my = w["m_cy"].new_vector(SV_INT);
    for (const gmap &m : maps)
    {
        mf.push_back(m.floor);
        md.push_back(m.dist);
        mg.push_back(m.flags);
        mt.push_back(m.tier);
        mx.push_back(m.cx);
        my.push_back(m.cy);
    }
    CrawlVector &la = w["l_a"].new_vector(SV_INT);
    CrawlVector &lb = w["l_b"].new_vector(SV_INT);
    CrawlVector &lk = w["l_kind"].new_vector(SV_INT);
    for (const glink &l : links)
    {
        la.push_back(l.a);
        lb.push_back(l.b);
        lk.push_back(l.kind);
    }

    // The Dungeon holds exactly the world's maps.
    ASSERT((int)maps.size() <= MAX_BRANCH_DEPTH);
    brdepth[BRANCH_DUNGEON] = maps.size();

    // Branches opening off the Dungeon open off a map of the matching floor;
    // the Depths open from the bottom floor's way on.
    vector<int> taken;
    for (branch_iterator it; it; ++it)
    {
        if (it->parent_branch != BRANCH_DUNGEON || !brentry[it->id].is_valid())
            continue;
        int pick = -1;
        if (it->id == BRANCH_DEPTHS)
        {
            for (size_t m = 0; m < maps.size(); ++m)
                if (maps[m].flags & WMAP_DEPTHS)
                    pick = m;
        }
        else
        {
            const int fe = max(1, min(WORLD_FLOORS,
                                      (brentry[it->id].depth - 1) / 3 + 1));
            vector<int> cand;
            for (size_t m = 0; m < maps.size(); ++m)
            {
                if (maps[m].floor == fe
                    && !(maps[m].flags & (WMAP_ENTRY | WMAP_DEPTHS))
                    && find(taken.begin(), taken.end(), (int)m) == taken.end())
                {
                    cand.push_back(m);
                }
            }
            if (!cand.empty())
                pick = cand[random2(cand.size())];
        }
        if (pick < 0)
            pick = maps.size() - 1;
        taken.push_back(pick);
        brentry[it->id] = dce_map_level(pick);
    }
}

// ---------------------------------------------------------------------------
// Entrances on generated maps
// ---------------------------------------------------------------------------

static string _link_key(char type, int id)
{
    return make_stringf("%c%d", type, id);
}

#define ARRIVAL_WAY_KEY "dce_arrival_way"

static int _pos_code(const coord_def &c)
{
    return c.x + c.y * GXM;
}

static coord_def _pos_decode(int v)
{
    return coord_def(v % GXM, v / GXM);
}

static bool _entrance_spot_ok(const coord_def &c)
{
    return in_bounds(c) && env.grid(c) == DNGN_FLOOR
           && !map_masked(c, MMT_VAULT) && !actor_at(c)
           && env.igrid(c) == NON_ITEM;
}

// Cells a crawler can walk on: open ground, shallow water, doors (not lava
// or deep water).
static bool _crawler_walkable(const coord_def &c)
{
    const dungeon_feature_type f = env.grid(c);
    if (feat_is_door(f))
        return true;
    return !feat_is_solid(f) && f != DNGN_DEEP_WATER && !feat_is_lava(f);
}

// The level's largest region of crawler-walkable cells.
static void _largest_walkable_region(FixedArray<bool, GXM, GYM> &best)
{
    FixedArray<int, GXM, GYM> zone(0);
    int next = 0, best_zone = 0, best_size = 0;
    for (rectangle_iterator ri(1); ri; ++ri)
    {
        if (zone(*ri) || !_crawler_walkable(*ri))
            continue;
        ++next;
        int size = 0;
        queue<coord_def> q;
        q.push(*ri);
        zone(*ri) = next;
        while (!q.empty())
        {
            const coord_def c = q.front();
            q.pop();
            ++size;
            for (adjacent_iterator ai(c); ai; ++ai)
                if (in_bounds(*ai) && !zone(*ai) && _crawler_walkable(*ai))
                {
                    zone(*ai) = next;
                    q.push(*ai);
                }
        }
        if (size > best_size)
            best_size = size, best_zone = next;
    }
    for (rectangle_iterator ri(0); ri; ++ri)
        best(*ri) = best_zone && zone(*ri) == best_zone;
}

/// Called while a world map is generated: turns the builder's stairs into
/// the map's own entrances (and nothing else).
void dce_world_place_links()
{
    const int m = dce_world_map(level_id::current());
    if (m < 0)
        return;

    // What this map needs.
    vector<pair<string, dungeon_feature_type>> need;
    for (int l = 0; l < dce_link_count(); ++l)
    {
        int a, b, kind;
        dce_link_ends(l, a, b, kind);
        if (kind == LINK_DESCENT)
        {
            if (a == m)
                need.emplace_back(_link_key('D', l), DNGN_STONE_STAIRS_DOWN_I);
            if (b == m)
                need.emplace_back(_link_key('A', l), DNGN_STONE_ARCH);
        }
        else if (a == m || b == m)
            need.emplace_back(_link_key('L', l), DNGN_STONE_STAIRS_DOWN_I);
    }

    // The crawler's first map: the shaft they were dropped through.
    if (m == 0)
        need.emplace(need.begin(), string(START_LINK), DNGN_STONE_ARCH);

    // The builder's stairs and hatches are connected to the whole level,
    // but its connectivity counts lava and deep water as passable: only the
    // spots a crawler can walk between (the level's largest walkable
    // region) are reused, spread apart.
    FixedArray<bool, GXM, GYM> walk_region(false);
    _largest_walkable_region(walk_region);
    vector<coord_def> spots;
    for (rectangle_iterator ri(1); ri; ++ri)
    {
        const dungeon_feature_type f = env.grid(*ri);
        if ((feat_is_stone_stair(f) || f == DNGN_ESCAPE_HATCH_DOWN
             || f == DNGN_ESCAPE_HATCH_UP)
            && walk_region(*ri))
        {
            spots.push_back(*ri);
        }
    }
    // More, if needed: open floor reachable from the first spot.
    if (spots.size() < need.size())
    {
        vector<coord_def> extra;
        const coord_def start = spots.empty() ? coord_def() : spots[0];
        if (!spots.empty())
        {
            FixedArray<bool, GXM, GYM> seen(false);
            queue<coord_def> q;
            q.push(start);
            seen(start) = true;
            while (!q.empty())
            {
                const coord_def c = q.front();
                q.pop();
                if (_entrance_spot_ok(c))
                    extra.push_back(c);
                for (adjacent_iterator ai(c); ai; ++ai)
                {
                    if (!in_bounds(*ai) || seen(*ai)
                        || feat_is_solid(env.grid(*ai))
                        || feat_is_water(env.grid(*ai))
                        || feat_is_lava(env.grid(*ai)))
                    {
                        continue;
                    }
                    seen(*ai) = true;
                    q.push(*ai);
                }
            }
        }
        else
        {
            for (rectangle_iterator ri(1); ri; ++ri)
                if (_entrance_spot_ok(*ri) && walk_region(*ri))
                    extra.push_back(*ri);
        }
        shuffle_array(extra);
        for (const coord_def &c : extra)
        {
            if (spots.size() >= need.size() + 4)
                break;
            spots.push_back(c);
        }
    }

    // Farthest-first choice keeps the entrances apart.
    shuffle_array(spots);
    vector<coord_def> chosen;
    while (chosen.size() < need.size() && !spots.empty())
    {
        size_t best = 0;
        int best_d = -1;
        for (size_t i = 0; i < spots.size(); ++i)
        {
            int d = 1000;
            for (const coord_def &c : chosen)
                d = min(d, grid_distance(c, spots[i]));
            if (d > best_d)
                best_d = d, best = i;
        }
        chosen.push_back(spots[best]);
        spots.erase(spots.begin() + best);
    }
    // Every other builder stair or hatch goes, inside the walkable region or
    // not: native stairs would bypass the world's own connections.
    const set<coord_def> keep(chosen.begin(), chosen.end());
    for (rectangle_iterator ri(1); ri; ++ri)
        if (!keep.count(*ri)
            && (feat_is_stone_stair(env.grid(*ri)) || feat_is_escape_hatch(env.grid(*ri))))
        {
            env.grid(*ri) = DNGN_FLOOR;
        }

    CrawlHashTable &pos = env.properties[LVL_LINKS].get_table();
    for (size_t i = 0; i < chosen.size(); ++i)
    {
        env.grid(chosen[i]) = need[i].second;
        pos[need[i].first] = _pos_code(chosen[i]);
    }
    dce_district_encounters();
    dce_mark_owned_goods();
}

// ---------------------------------------------------------------------------
// The arrival zone. The crawler lands with whatever they had on Earth, so the
// first map is checked against the entrance requirements by real paths from
// the shaft, not straight-line distance:
//  * no elite or boss within the first 30 actions' walk (plus what the
//    crawler could see from there), nor able to reach the shaft that fast;
//  * no venomous, explosive or electrical signature threat there either;
//  * at most two ordinary level 1-2 hostiles in sight of the shaft;
//  * an ordinary weapon reachable within 30 steps without passing a hostile;
//  * a way from the shaft to a passage that skirts the opening encounter.
// Creatures that break a rule are moved, awake or asleep as they were, to a
// far part of the same map: the district keeps its population and its danger.
// ---------------------------------------------------------------------------
#define ARRIVAL_ACTIONS 30
#define ARRIVAL_SIGHT   LOS_DEFAULT_RANGE

static bool _arrival_walkable(const coord_def &c)
{
    return _crawler_walkable(c);
}

// Walking distance from the shaft; blocked cells are skipped. -1: unreachable.
static void _arrival_paths(const coord_def &from, const set<coord_def> &blocked,
                           map<coord_def, int> &dist)
{
    dist.clear();
    queue<coord_def> q;
    dist[from] = 0;
    q.push(from);
    while (!q.empty())
    {
        const coord_def c = q.front();
        q.pop();
        for (adjacent_iterator ai(c); ai; ++ai)
        {
            if (!in_bounds(*ai) || dist.count(*ai) || blocked.count(*ai)
                || !_arrival_walkable(*ai))
            {
                continue;
            }
            dist[*ai] = dist[c] + 1;
            q.push(*ai);
        }
    }
}

static int _path_to(const map<coord_def, int> &dist, const coord_def &c)
{
    auto it = dist.find(c);
    if (it != dist.end())
        return it->second;
    // A swimmer or flier off the walkable grid: the nearest walkable cell.
    int best = -1;
    for (adjacent_iterator ai(c); ai; ++ai)
    {
        auto jt = dist.find(*ai);
        if (jt != dist.end() && (best < 0 || jt->second + 1 < best))
            best = jt->second + 1;
    }
    return best;
}

static bool _arrival_signature(const monster &mons)
{
    if (mon_explodes_on_death(mons.type))
        return true;
    for (int i = 0; i < MAX_NUM_ATTACKS; ++i)
    {
        const attack_flavour af = mons_attack_spec(mons, i).flavour;
        if (af == AF_POISON || af == AF_POISON_STRONG
            || af == AF_POISON_PARALYSE || af == AF_ELEC)
        {
            return true;
        }
    }
    for (spell_type sp : { SPELL_ELECTRICAL_BOLT, SPELL_LIGHTNING_BOLT,
                           SPELL_SHOCK, SPELL_CHAIN_LIGHTNING, SPELL_ARCJOLT,
                           SPELL_SPIT_POISON, SPELL_POISON_ARROW, SPELL_STING })
    {
        if (mons.has_spell(sp))
            return true;
    }
    return false;
}

static bool _arrival_elite(const monster &mons)
{
    return dce_boss_rank(mons) > 0 || mons_is_unique(mons.type)
           || mons.get_experience_level() >= 5;
}

static bool _arrival_watcher(const monster &mons)
{
    if (mons_class_is_firewood(mons.type))
        return false;
    if (!_arrival_elite(mons) && !_arrival_signature(mons))
        return false;
    // A growth that only bursts when struck watches nothing.
    return !mons.is_stationary() || mons.has_spells();
}

// Too dangerous to meet in the opening: the crawler could walk into its sight
// within the first actions, or it (awake) could cover the way to the shaft.
static bool _arrival_too_close(const monster &mons, int path)
{
    if (path < 0)
        return false;
    if (path <= ARRIVAL_ACTIONS + ARRIVAL_SIGHT)
        return true;
    const bool awake = mons.behaviour != BEH_SLEEP;
    const int speed = max(1, mons.speed);
    return awake && path * BASELINE_DELAY / speed <= ARRIVAL_ACTIONS;
}

namespace
{
    struct arrival_state
    {
        coord_def shaft;
        map<coord_def, int> dist;
        vector<monster *> crowding;     // must move elsewhere
        vector<monster *> opening;      // the initial visible group
        int weapon = -1;                // path to the nearest safe weapon
        coord_def weapon_at;
        bool escape = false;
        bool unwatched = false;         // a way out not in sight of a threat
        vector<coord_def> way_out;      // shortest way to a passage
        int elite_near = 0, signature_near = 0, visible = 0, visible_bad = 0;
    };
}

// A threat that can see a cell and act on it from there: elites and signature
// threats that move or shoot (an explosive growth is only a danger if struck).
static bool _arrival_watcher(const monster &mons);

// The passage entrances of the arrival map.
static vector<coord_def> _arrival_exits()
{
    vector<coord_def> out;
    if (!env.properties.exists(LVL_LINKS))
        return out;
    const CrawlHashTable &pos = env.properties[LVL_LINKS].get_table();
    for (const auto &e : pos)
        if (e.first != START_LINK)
            out.push_back(_pos_decode(e.second.get_int()));
    return out;
}

static bool _arrival_sees(const coord_def &from, const coord_def &c)
{
    return grid_distance(from, c) <= ARRIVAL_SIGHT
           && cell_see_cell_nocache(from, c);
}

static bool _arrival_watches(const monster &mons, const coord_def &c)
{
    return _arrival_sees(mons.pos(), c);
}

// Walking paths from the shaft that need no fight: nothing hostile on or next
// to the way, and no elite or signature threat watching it.
static void _arrival_safe_paths(const arrival_state &st,
                                map<coord_def, int> &safe)
{
    set<coord_def> blocked;
    for (monster_iterator mi; mi; ++mi)
    {
        if (mi->attitude != ATT_HOSTILE)
            continue;
        if (!mons_class_is_firewood(mi->type))
            for (radius_iterator ri(mi->pos(), 1, C_SQUARE); ri; ++ri)
                blocked.insert(*ri);
        if (_arrival_watcher(**mi))
            for (radius_iterator ri(mi->pos(), ARRIVAL_SIGHT, C_SQUARE); ri; ++ri)
                if (_arrival_watches(**mi, *ri))
                    blocked.insert(*ri);
    }
    blocked.erase(st.shaft);

    // An awake hostile that can see the crawler (at the shaft, or on the
    // cell) comes after them: a cell it can stand next to by the time the
    // crawler gets there is not reached without a fight. Monster moves are
    // counted by straight-line distance at its own speed (a lower bound,
    // so the check errs towards caution).
    vector<const monster *> pursuers;
    for (monster_iterator mi; mi; ++mi)
        if (mi->attitude == ATT_HOSTILE && mi->behaviour != BEH_SLEEP
            && !mons_class_is_firewood(mi->type) && !mi->is_stationary())
        {
            pursuers.push_back(*mi);
        }
    auto caught = [&](const coord_def &c, int steps) {
        for (const monster *m : pursuers)
        {
            if (!_arrival_sees(m->pos(), st.shaft) && !_arrival_sees(m->pos(), c))
                continue;
            const int reach = max(0, grid_distance(m->pos(), c) - 1)
                              * BASELINE_DELAY / max(1, m->speed);
            if (reach <= steps)
                return true;
        }
        return false;
    };
    safe.clear();
    queue<coord_def> q;
    safe[st.shaft] = 0;
    q.push(st.shaft);
    while (!q.empty())
    {
        const coord_def c = q.front();
        q.pop();
        for (adjacent_iterator ai(c); ai; ++ai)
        {
            if (!in_bounds(*ai) || safe.count(*ai) || blocked.count(*ai)
                || !_arrival_walkable(*ai) || caught(*ai, safe[c] + 1))
            {
                continue;
            }
            safe[*ai] = safe[c] + 1;
            q.push(*ai);
        }
    }
}

static void _arrival_way_out(arrival_state &st);

// On a compact map (no cell past the 30-action walk plus sight), a sleeping
// threat still counts as avoidable if the crawler cannot reach it within 30
// actions and it can see neither the shaft nor the shortest way out.
static bool _arrival_avoidable(const monster &mons, const coord_def &at,
                               int path, const arrival_state &st)
{
    if (path <= ARRIVAL_ACTIONS || mons.behaviour != BEH_SLEEP)
        return false;
    if (_arrival_sees(at, st.shaft))
        return false;
    for (const coord_def &w : st.way_out)
        if (_arrival_sees(at, w))
            return false;
    return true;
}

static void _arrival_measure(arrival_state &st)
{
    _arrival_paths(st.shaft, {}, st.dist);
    _arrival_way_out(st);
    st.crowding.clear();
    st.opening.clear();
    st.elite_near = st.signature_near = st.visible = st.visible_bad = 0;

    vector<monster *> seen;
    for (monster_iterator mi; mi; ++mi)
    {
        monster &mons = **mi;
        if (mons.attitude != ATT_HOSTILE)
            continue;
        // Explosive growths count even though they never move.
        const bool sig = _arrival_signature(mons);
        if (mons_class_is_firewood(mons.type) && !sig)
            continue;
        const int path = _path_to(st.dist, mons.pos());
        const bool elite = _arrival_elite(mons);
        if ((elite || sig) && _arrival_too_close(mons, path)
            && !_arrival_avoidable(mons, mons.pos(), path, st))
        {
            (elite ? st.elite_near : st.signature_near)++;
            st.crowding.push_back(&mons);
            continue;
        }
        if (!mons.is_stationary()
            && grid_distance(mons.pos(), st.shaft) <= ARRIVAL_SIGHT
            && cell_see_cell_nocache(st.shaft, mons.pos()))
        {
            seen.push_back(&mons);
        }
    }
    // Weakest first: those are the ones allowed to stay in sight.
    sort(seen.begin(), seen.end(), [&](monster *a, monster *b) {
        return a->get_experience_level() < b->get_experience_level();
    });
    st.visible = seen.size();
    for (monster *m : seen)
    {
        if (m->get_experience_level() > 2 || st.opening.size() >= 2)
        {
            st.visible_bad++;
            st.crowding.push_back(m);
        }
        else
            st.opening.push_back(m);
    }

    map<coord_def, int> safe;
    _arrival_safe_paths(st, safe);
    st.weapon = -1;
    for (int i = 0; i < MAX_ITEMS; ++i)
    {
        const item_def &it = env.item[i];
        if (!it.defined() || it.base_type != OBJ_WEAPONS || is_range_weapon(it)
            || !in_bounds(it.pos))
        {
            continue;
        }
        // One the crawler can see from where they land: an opportunity they
        // know about, not one hidden round a corner.
        auto p = safe.find(it.pos);
        if (p != safe.end() && p->second <= ARRIVAL_ACTIONS
            && _arrival_sees(st.shaft, it.pos)
            && (st.weapon < 0 || p->second < st.weapon))
        {
            st.weapon = p->second;
            st.weapon_at = it.pos;
        }
    }

    // Around the opening encounter: two tiles' berth, to any passage.
    set<coord_def> berth;
    for (monster *m : st.opening)
        for (radius_iterator ri(m->pos(), 2, C_SQUARE); ri; ++ri)
            berth.insert(*ri);
    berth.erase(st.shaft);
    map<coord_def, int> around;
    _arrival_paths(st.shaft, berth, around);
    st.escape = false;
    if (env.properties.exists(LVL_LINKS))
    {
        const CrawlHashTable &pos = env.properties[LVL_LINKS].get_table();
        for (const auto &e : pos)
            if (e.first != START_LINK
                && around.count(_pos_decode(e.second.get_int())))
            {
                st.escape = true;
            }
    }

    // A way out of the arrival map that no elite or signature threat can see:
    // meeting one is then the crawler's choice.
    set<coord_def> watched;
    for (monster_iterator mi; mi; ++mi)
        if (mi->attitude == ATT_HOSTILE && _arrival_watcher(**mi))
            for (radius_iterator ri(mi->pos(), ARRIVAL_SIGHT, C_SQUARE); ri; ++ri)
                if (_arrival_watches(**mi, *ri))
                    watched.insert(*ri);
    watched.erase(st.shaft);
    map<coord_def, int> quiet;
    _arrival_paths(st.shaft, watched, quiet);
    st.unwatched = false;
    for (const coord_def &x : _arrival_exits())
        if (quiet.count(x))
            st.unwatched = true;
}

// The shortest way from the shaft to a passage, for moving threats off it.
static string _link_at(const coord_def &p);

/// How much a newcomer's way out is worth: a passage into another district
/// beats one deeper into this district, which beats an optional side area.
static int _exit_penalty(const coord_def &p)
{
    const string k = _link_at(p);
    if (k.size() < 2 || k[0] != 'L')
        return 0;
    int a, b, kind;
    dce_link_ends(atoi(k.c_str() + 1), a, b, kind);
    const int here = dce_world_map(level_id::current());
    const int there = a == here ? b : a;
    if (dce_map_flags(there) & WMAP_OPTIONAL)
        return 2000;
    return dce_map_district(there) == dce_map_district(here) ? 1000 : 0;
}

static void _arrival_way_out(arrival_state &st)
{
    st.way_out.clear();
    coord_def best;
    int best_d = INT_MAX;
    for (const coord_def &x : _arrival_exits())
    {
        auto it = st.dist.find(x);
        if (it == st.dist.end())
            continue;
        const int d = it->second + _exit_penalty(x);
        if (d < best_d)
            best_d = d, best = x;
    }
    if (best_d < INT_MAX)
    {
        coord_def c = best;
        st.way_out.push_back(c);
        while (c != st.shaft)
        {
            coord_def next = c;
            for (adjacent_iterator ai(c); ai; ++ai)
            {
                auto it = st.dist.find(*ai);
                if (it != st.dist.end() && it->second < st.dist[next])
                    next = *ai;
            }
            if (next == c)
                break;
            c = next;
            st.way_out.push_back(c);
        }
    }
}

static bool _arrival_relocate(monster &mons, const arrival_state &st,
                              const vector<coord_def> *keep_clear = nullptr)
{
    vector<coord_def> spots;
    for (const auto &p : st.dist)
    {
        if (keep_clear)
        {
            bool near_way = false;
            for (const coord_def &w : *keep_clear)
                if (grid_distance(w, p.first) <= ARRIVAL_SIGHT + 1)
                {
                    near_way = true;
                    break;
                }
            if (near_way)
                continue;
        }
        if (p.second <= ARRIVAL_ACTIONS + ARRIVAL_SIGHT + 1
            || actor_at(p.first) || !monster_habitable_grid(&mons, p.first)
            || cell_see_cell_nocache(st.shaft, p.first)
            || feat_is_door(env.grid(p.first)))
        {
            continue;
        }
        if (mons.behaviour != BEH_SLEEP
            && p.second * BASELINE_DELAY / max(1, mons.speed)
               <= ARRIVAL_ACTIONS)
        {
            continue;
        }
        spots.push_back(p.first);
    }
    // A compact map has no such distant cells: a sleeping threat may stay
    // past the 30-action walk where it sees neither the shaft nor the way out.
    if (spots.empty() && mons.behaviour == BEH_SLEEP)
    {
        for (const auto &p : st.dist)
        {
            if (p.second <= ARRIVAL_ACTIONS || actor_at(p.first)
                || !monster_habitable_grid(&mons, p.first)
                || feat_is_door(env.grid(p.first)))
            {
                continue;
            }
            if (_arrival_avoidable(mons, p.first, p.second, st))
                spots.push_back(p.first);
        }
    }
    if (spots.empty())
        return false;
    mons.move_to(spots[random2(spots.size())], MV_INTERNAL);
    return true;
}

static vector<coord_def> _arrival_weapon_spots(const arrival_state &st)
{
    // The same "without a fight" paths the check uses.
    map<coord_def, int> safe;
    _arrival_safe_paths(st, safe);
    auto ok = [](const coord_def &c) {
        const dungeon_feature_type f = env.grid(c);
        return feat_has_solid_floor(f) && !feat_is_stair(f) && !feat_is_door(f)
               && !feat_is_trap(f) && f != DNGN_STONE_ARCH && !actor_at(c);
    };
    vector<coord_def> spots;
    for (const auto &p : safe)
        if (p.second >= 3 && p.second <= ARRIVAL_SIGHT && ok(p.first)
            && _arrival_sees(st.shaft, p.first))
        {
            spots.push_back(p.first);
        }
    if (spots.empty())
        for (const auto &p : safe)
            if (p.second >= 1 && p.second <= ARRIVAL_ACTIONS && ok(p.first)
                && _arrival_sees(st.shaft, p.first))
            {
                spots.push_back(p.first);
            }
    return spots;
}

static void _arrival_place_weapon(const arrival_state &st)
{
    const vector<coord_def> spots = _arrival_weapon_spots(st);
    if (spots.empty())
        return;
    // Ordinary debris of the levels above: nothing enchanted or branded.
    static const weapon_type kinds[] = { WPN_CLUB, WPN_DAGGER, WPN_HAND_AXE,
                                         WPN_SPEAR, WPN_SHORT_SWORD,
                                         WPN_WHIP };
    int idx = items(false, OBJ_WEAPONS, RANDOM_ELEMENT(kinds), 0, SPWPN_NORMAL);
    if (idx == NON_ITEM)
        return;
    item_def &it = env.item[idx];
    it.plus = 0;
    move_item_to_grid(&idx, spots[random2(spots.size())]);
}

// The System's first supplies: two medical dressings and an antidote, where a
// weapon could be reached without a fight (one of the map's ordinary pickups).
#define EARLY_SUPPLY_KEY "dce_early_supply"

static void _arrival_place_supplies(const arrival_state &st)
{
    const vector<coord_def> spots = _arrival_weapon_spots(st);
    if (spots.empty())
        return;
    const coord_def at = spots[random2(spots.size())];
    item_def d = dce_make_supply("dressing", 2);
    item_def a = dce_make_supply("antidote", 1);
    d.props[EARLY_SUPPLY_KEY] = true;
    a.props[EARLY_SUPPLY_KEY] = true;
    copy_item_to_grid(d, at);
    copy_item_to_grid(a, at);
}

/// Steps from a cell to the nearest safe room by walking (doors open), or
/// -1 if none can be reached.
static int _steps_to_safe_room(const coord_def &from)
{
    map<coord_def, int> dist;
    queue<coord_def> q;
    dist[from] = 0;
    q.push(from);
    while (!q.empty())
    {
        const coord_def c = q.front();
        q.pop();
        if (dce_safe_room_at(c))
            return dist[c];
        for (adjacent_iterator ai(c); ai; ++ai)
            if (in_bounds(*ai) && !dist.count(*ai) && _crawler_walkable(*ai))
            {
                dist[*ai] = dist[c] + 1;
                q.push(*ai);
            }
    }
    return -1;
}

// A hunter with venom, a charge or a shock can find a crawler anywhere on the
// map the moment exploration reaches it, and outrun them: on the arrival map
// such mobile signature threats give way to other members of the district's
// own population. The district keeps them on its other maps.
static void _arrival_swap_hunters()
{
    const level_id here = level_id::current();
    vector<monster *> hunters;
    for (monster_iterator mi; mi; ++mi)
        if (mi->attitude == ATT_HOSTILE && !mi->is_stationary()
            && _arrival_signature(**mi) && !_arrival_elite(**mi))
        {
            hunters.push_back(*mi);
        }
    for (monster *m : hunters)
    {
        const coord_def at = m->pos();
        const beh_type beh = m->behaviour == BEH_SLEEP ? BEH_SLEEP : BEH_HOSTILE;
        const string was = m->name(DESC_PLAIN, true);
        monster_die(*m, KILL_RESET, NON_MONSTER, true);
        for (int tries = 0; tries < 12; ++tries)
        {
            const monster_type mt = dce_district_pick(here, RANDOM_MOBILE_MONSTER);
            if (mt == MONS_NO_MONSTER || !monster_habitable_grid(mt, at))
                continue;
            mgen_data mg(mt);
            mg.pos = at;
            mg.proximity = PROX_ANYWHERE;
            mg.behaviour = beh;
            mg.flags |= MG_FORCE_PLACE;
            monster *r = place_monster(mg, true);
            if (!r)
                continue;
            if (_arrival_signature(*r) || _arrival_elite(*r))
            {
                monster_die(*r, KILL_RESET, NON_MONSTER, true);
                continue;
            }
            dprf("dce arrival: %s at %d,%d became %s", was.c_str(), at.x, at.y,
                 r->name(DESC_PLAIN, true).c_str());
            break;
        }
    }
}

static void _shape_arrival(const coord_def &shaft)
{
    arrival_state st;
    st.shaft = shaft;
    _arrival_swap_hunters();
    for (int pass = 0; pass < 3; ++pass)
    {
        _arrival_measure(st);
        bool moved = false;
        for (monster *m : st.crowding)
            moved |= _arrival_relocate(*m, st);
        // The opening group must leave a way round it; if not, it moves too.
        if (!st.escape)
            for (monster *m : st.opening)
                moved |= _arrival_relocate(*m, st);
        if (!moved)
            break;
    }
    // Leaving must be possible without being seen by a threat: the ones that
    // watch the shortest way out move to where they do not.
    for (int pass = 0; pass < 4; ++pass)
    {
        _arrival_measure(st);
        if (st.unwatched || st.way_out.empty())
            break;
        bool moved = false;
        for (monster_iterator mi; mi; ++mi)
        {
            if (mi->attitude != ATT_HOSTILE || !_arrival_watcher(**mi))
                continue;
            for (const coord_def &w : st.way_out)
                if (_arrival_watches(**mi, w))
                {
                    moved |= _arrival_relocate(**mi, st, &st.way_out);
                    break;
                }
        }
        if (!moved)
            break;
    }
    _arrival_measure(st);
    // The opening group may be in sight, but not crowding the shaft so close
    // that no weapon can be reached without a fight.
    if (st.weapon < 0 && _arrival_weapon_spots(st).empty())
    {
        for (monster_iterator mi; mi; ++mi)
            if (mi->attitude == ATT_HOSTILE
                && !mons_class_is_firewood(mi->type)
                && grid_distance(mi->pos(), shaft) <= 2)
            {
                _arrival_relocate(**mi, st);
            }
        _arrival_measure(st);
    }
    // Still none: an awake hunter that sees the shaft would run down any
    // crawler going for a weapon. It keeps its nature, somewhere further off.
    if (st.weapon < 0 && _arrival_weapon_spots(st).empty())
    {
        vector<monster *> chasers;
        for (monster_iterator mi; mi; ++mi)
            if (mi->attitude == ATT_HOSTILE && mi->behaviour != BEH_SLEEP
                && !mons_class_is_firewood(mi->type) && !mi->is_stationary()
                && _arrival_sees(mi->pos(), shaft))
            {
                chasers.push_back(*mi);
            }
        for (monster *m : chasers)
            _arrival_relocate(*m, st);
        _arrival_measure(st);
    }
    if (st.weapon < 0)
        _arrival_place_weapon(st);
    _arrival_place_supplies(st);

    // The way the System leaves open: the shortest walk from the shaft to a
    // passage is nobody's territory either, so a crawler dropped among a clan
    // can always walk out without trespassing (they can still be followed).
    _arrival_measure(st);
    CrawlVector &way = env.properties[ARRIVAL_WAY_KEY].new_vector(SV_INT);
    way.clear();
    for (const coord_def &c : st.way_out)
        way.push_back(_pos_code(c));
}

/// Called once a world map's monsters and items are all in place (dungeon.cc
/// _build_dungeon_level): the arrival map is checked against the entrance
/// requirements and adjusted.
void dce_world_shape_arrival()
{
    if (dce_world_map(level_id::current()) != 0
        || !env.properties.exists(LVL_LINKS))
    {
        return;
    }
    const CrawlHashTable &pos = env.properties[LVL_LINKS].get_table();
    if (pos.exists(START_LINK))
        _shape_arrival(_pos_decode(pos[START_LINK].get_int()));
}

/// Within the drop zone round the arrival shaft: no creature's territory
/// (the System put the crawler there, they didn't walk in).
bool dce_world_near_arrival(const coord_def &p)
{
    if (dce_world_map(level_id::current()) != 0
        || !env.properties.exists(LVL_LINKS))
    {
        return false;
    }
    const CrawlHashTable &pos = env.properties[LVL_LINKS].get_table();
    if (pos.exists(START_LINK)
        && grid_distance(p, _pos_decode(pos[START_LINK].get_int())) <= 7)
    {
        return true;
    }
    if (env.properties.exists(ARRIVAL_WAY_KEY))
        for (const auto &v : env.properties[ARRIVAL_WAY_KEY].get_vector())
            if (grid_distance(p, _pos_decode(v.get_int())) <= 2)
                return true;
    return false;
}

string dce_arrival_report(bool verbose)
{
    if (dce_world_map(level_id::current()) != 0
        || !env.properties.exists(LVL_LINKS))
    {
        return "";
    }
    const CrawlHashTable &pos = env.properties[LVL_LINKS].get_table();
    if (!pos.exists(START_LINK))
        return "";
    arrival_state st;
    st.shaft = _pos_decode(pos[START_LINK].get_int());
    _arrival_measure(st);
    if (verbose)
    {
        int spots = 0;
        for (const auto &p : st.dist)
            if (p.second > ARRIVAL_ACTIONS + ARRIVAL_SIGHT + 1)
                spots++;
        int weapons = 0;
        for (int i = 0; i < MAX_ITEMS; ++i)
            if (env.item[i].defined() && env.item[i].base_type == OBJ_WEAPONS
                && in_bounds(env.item[i].pos))
            {
                weapons++;
            }
        mprf("PT: O cells %d, far %d, weapon spots %d, weapons on map %d, opening %d",
             (int)st.dist.size(), spots, (int)_arrival_weapon_spots(st).size(),
             weapons, (int)st.opening.size());
        for (monster *m : st.opening)
            mprf("PT: O opening %s at %d,%d", m->name(DESC_PLAIN, true).c_str(),
                 m->pos().x, m->pos().y);
        for (int i = 0; i < MAX_ITEMS; ++i)
            if (env.item[i].defined() && env.item[i].base_type == OBJ_WEAPONS
                && in_bounds(env.item[i].pos))
            {
                mprf("PT: O weapon %s at %d,%d path %d", env.item[i].name(DESC_PLAIN).c_str(),
                     env.item[i].pos.x, env.item[i].pos.y,
                     _path_to(st.dist, env.item[i].pos));
            }
        for (adjacent_iterator ai(st.shaft); ai; ++ai)
            mprf("PT: O around %d,%d: %s", ai->x, ai->y,
                 dungeon_feature_name(env.grid(*ai)));
        for (monster *m : st.crowding)
            mprf("PT: O %s path %d speed %d %s at %d,%d", m->name(DESC_PLAIN, true).c_str(),
                 _path_to(st.dist, m->pos()), m->speed,
                 m->behaviour == BEH_SLEEP ? "asleep" : "awake", m->pos().x, m->pos().y);
    }
    int hostile = 0, awake = 0, hunters = 0;
    for (monster_iterator mi; mi; ++mi)
        if (mi->attitude == ATT_HOSTILE && !mons_class_is_firewood(mi->type))
        {
            hostile++, awake += mi->behaviour != BEH_SLEEP;
            hunters += !mi->is_stationary() && _arrival_signature(**mi)
                       && !_arrival_elite(**mi);
        }
    const int way = env.properties.exists(ARRIVAL_WAY_KEY)
        ? env.properties[ARRIVAL_WAY_KEY].get_vector().size() : 0;
    // Toll posts whose ground reaches the drop zone, when the map had
    // another passage to give the post to.
    int passages = 0, posts = 0;
    for (const auto &e : pos)
        passages += e.first[0] == 'L';
    for (monster_iterator mi; mi; ++mi)
        if (mi->props.exists("dce_guard_pos")
            && grid_distance(mi->props["dce_guard_pos"].get_coord(), st.shaft) <= 10)
        {
            posts++;
        }
    // The early supplies, by a path free of a fight.
    map<coord_def, int> safe;
    _arrival_safe_paths(st, safe);
    int med = -1;
    for (int i = 0; i < MAX_ITEMS; ++i)
        if (env.item[i].defined() && in_bounds(env.item[i].pos)
            && env.item[i].props.exists(EARLY_SUPPLY_KEY)
            && safe.count(env.item[i].pos))
        {
            const int d = safe[env.item[i].pos];
            med = med < 0 ? d : min(med, d);
        }
    return make_stringf("e=%d s=%d v=%d vb=%d w=%d x=%d u=%d m=%d h=%d a=%d o=%d t=%d med=%d sr=%d",
                        st.elite_near, st.signature_near, st.visible,
                        st.visible_bad, st.weapon, st.escape ? 1 : 0,
                        st.unwatched ? 1 : 0, hunters, hostile, awake, way,
                        passages > 1 ? posts : 0, med,
                        _steps_to_safe_room(st.shaft));
}

static string _link_at(const coord_def &p)
{
    if (!env.properties.exists(LVL_LINKS) || dce_world_map(level_id::current()) < 0)
        return "";
    const int code = _pos_code(p);
    for (const auto &e : env.properties[LVL_LINKS].get_table())
        if (e.second.get_int() == code)
            return e.first;
    return "";
}

/// This map's entrances as "key x y" lines (tests and tools).
string dce_world_links_here()
{
    string out;
    if (!env.properties.exists(LVL_LINKS))
        return out;
    for (const auto &e : env.properties[LVL_LINKS].get_table())
    {
        const coord_def c = _pos_decode(e.second.get_int());
        out += make_stringf("%s %d %d\n", e.first.c_str(), c.x, c.y);
    }
    return out;
}

bool dce_passage_at(const coord_def &p)
{
    const string k = _link_at(p);
    return !k.empty() && (k[0] == 'L' || k[0] == 'D')
           && feat_is_stone_stair(env.grid(p));
}

bool dce_descent_at(const coord_def &p)
{
    const string k = _link_at(p);
    return !k.empty() && k[0] == 'D';
}

/// A stairwell down to a floor this build doesn't open. Says so.
bool dce_descent_sealed(const coord_def &p)
{
    const string k = _link_at(p);
    if (k.empty() || k[0] != 'D')
        return false;
    int a, b, kind;
    dce_link_ends(atoi(k.c_str() + 1), a, b, kind);
    if (dce_map_floor(b) <= OPEN_FLOORS)
        return false;
    mprf(MSGCH_GOD, "<lightcyan>[SYSTEM]</lightcyan> Stairwell to Floor %d "
         "registered. Access is sealed for this season; the floor you "
         "are on is all there is, crawler. Make it count.", dce_map_floor(b));
    return true;
}

level_id dce_passage_destination(const coord_def &p, bool for_real)
{
    const string k = _link_at(p);
    if (k.empty() || k[0] == 'A')
        return level_id();
    const int l = atoi(k.c_str() + 1);
    int a, b, kind;
    dce_link_ends(l, a, b, kind);
    const int here = dce_world_map(level_id::current());
    const int there = kind == LINK_DESCENT ? b : (a == here ? b : a);
    if (for_real)
    {
        you.props[ARRIVE_KEY] = kind == LINK_DESCENT ? _link_key('A', l) : k;
        you.props[KNOWN_KEY].get_table()[k] = true;
    }
    return dce_map_level(there);
}

bool dce_arrival_pos(coord_def &pos)
{
    if (!you.props.exists(ARRIVE_KEY))
    {
        dprf("dce arrival: no arrival key");
        return false;
    }
    const string k = you.props[ARRIVE_KEY].get_string();
    you.props.erase(ARRIVE_KEY);
    if (!env.properties.exists(LVL_LINKS)
        || !env.properties[LVL_LINKS].get_table().exists(k))
    {
        dprf("dce arrival: %s has no entrance here", k.c_str());
        return false;
    }
    pos = _pos_decode(env.properties[LVL_LINKS].get_table()[k].get_int());
    you.props[KNOWN_KEY].get_table()[k] = true;
    return in_bounds(pos);
}

static const char *_link_kind_name(int kind)
{
    switch (kind)
    {
    case LINK_ROAD:     return "road";
    case LINK_WATERWAY: return "flooded channel";
    case LINK_CRAWLWAY: return "crawlway";
    case LINK_STREET:   return "street";
    case LINK_DESCENT:  return "stairwell";
    default:            return "tunnel";
    }
}

const char *dce_passage_kind_name(int kind)
{
    return _link_kind_name(kind);
}

int dce_passage_kind(const coord_def &p)
{
    const string k = _link_at(p);
    if (k.empty())
        return -1;
    if (k[0] == 'A' || k == START_LINK)
        return LINK_LANDING;
    int a, b, kind;
    dce_link_ends(atoi(k.c_str() + 1), a, b, kind);
    return kind;
}

string dce_passage_description(const coord_def &p)
{
    const string k = _link_at(p);
    if (k.empty())
        return "";
    if (k == START_LINK)
        return "collapsed shaft you were dropped through";
    const int l = atoi(k.c_str() + 1);
    int a, b, kind;
    dce_link_ends(l, a, b, kind);
    if (k[0] == 'A')
        return "collapsed stairwell you came down";
    if (k[0] == 'D')
        return make_stringf("stairwell down to Floor %d", dce_map_floor(b));
    const int here = dce_world_map(level_id::current());
    const int there = a == here ? b : a;
    const string dname = dce_district_display_name(dce_map_district(there));
    const bool optional = dce_map_flags(there) & WMAP_OPTIONAL;
    if (dce_map_district(there) == dce_map_district(here))
    {
        return make_stringf("%s leading %s %s", _link_kind_name(kind),
                            optional ? "to a side area of" : "further into",
                            dname.c_str());
    }
    return make_stringf("%s leading to %s", _link_kind_name(kind), dname.c_str());
}

// ---------------------------------------------------------------------------
// Arrival: floor collapse, knowledge
// ---------------------------------------------------------------------------

/// A newcomer's first look round: the System marks the passage at the end
/// of the way it kept clear (nobody's territory), so a crawler dropped among
/// a clan knows which way out won't start a fight. Once per game.
static void _show_arrival_exit()
{
    if (dce_world_map(level_id::current()) != 0
        || you.props.exists("dce_exit_shown")
        || !env.properties.exists(ARRIVAL_WAY_KEY))
    {
        return;
    }
    const CrawlVector &way = env.properties[ARRIVAL_WAY_KEY].get_vector();
    if (way.empty())
        return;
    you.props["dce_exit_shown"] = true;
    const coord_def p = _pos_decode(way[0].get_int());
    const string key = _link_at(p);
    if (key.empty())
        return;
    // The exit and the unclaimed way to it, so travel can follow it.
    for (const auto &v : way)
    {
        const coord_def c = _pos_decode(v.get_int());
        if (!in_bounds(c))
            continue;
        map_cell &k = env.map_knowledge(c);
        if (!k.seen() && !k.mapped())
        {
            k.set_feature(env.grid(c));
            set_terrain_mapped(c);
        }
    }
    dce_reveal_link(key);
    mprf(MSGCH_GOD, "<cyan>System: Nearest exit marked on your map: %s, and "
         "the way there. Nobody claims that way. Anywhere else, ask first.</cyan>",
         dce_passage_description(p).c_str());
}

void dce_world_arrived()
{
    const int m = dce_world_map(level_id::current());
    if (m < 0)
        return;
    _show_arrival_exit();
    const int floor = dce_map_floor(m);
    const int closed = you.props.exists(CLOSED_KEY)
                       ? you.props[CLOSED_KEY].get_int() : 0;
    if (floor - 1 <= closed)
        return;
    you.props[CLOSED_KEY] = floor - 1;
    int gone = 0;
    for (int o = 0; o < dce_world_map_count(); ++o)
    {
        if (dce_map_floor(o) >= floor || !is_existing_level(dce_map_level(o)))
            continue;
        delete_level(dce_map_level(o));
        ++gone;
    }
    if (gone)
    {
        mprf(MSGCH_GOD, "<cyan>Above you, the stairwell grinds shut. Floor %d "
             "is closed to crawlers for good.</cyan>", floor - 1);
    }
}

/// Someone told the crawler about a passage: mark it known. False if it
/// already was, or isn't a passage.
bool dce_reveal_link(const string &key)
{
    if (!dce_world_game() || dce_link_known(key))
        return false;
    you.props[KNOWN_KEY].get_table()[key] = true;
    return true;
}

bool dce_link_known(const string &key)
{
    return you.props.exists(KNOWN_KEY)
           && you.props[KNOWN_KEY].get_table().exists(key);
}

/// Entrances on the current map, for the overview.
vector<pair<string, string>> dce_world_here_lines()
{
    vector<pair<string, string>> out;
    const int here = dce_world_map(level_id::current());
    if (here < 0 || !env.properties.exists(LVL_LINKS))
        return out;
    for (const auto &e : env.properties[LVL_LINKS].get_table())
    {
        const coord_def p = _pos_decode(e.second.get_int());
        if (!env.map_knowledge(p).seen() && !dce_link_known(e.first))
            continue;
        string desc = dce_passage_description(p);
        if (!desc.empty())
            desc[0] = toupper_safe(desc[0]);
        out.emplace_back(e.first[0] == 'D' ? "Way down" : "Passage", desc);
    }
    return out;
}

/// Mark entrances on this map that the crawler can see.
void dce_world_note_seen()
{
    if (dce_world_map(level_id::current()) < 0 || !env.properties.exists(LVL_LINKS))
        return;
    for (const auto &e : env.properties[LVL_LINKS].get_table())
    {
        const coord_def p = _pos_decode(e.second.get_int());
        if (you.see_cell(p) && !dce_link_known(e.first))
            you.props[KNOWN_KEY].get_table()[e.first] = true;
    }
}
