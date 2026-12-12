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
#include "monster.h"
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

static void _quiet_arrival(const coord_def &shaft);
// Major floors open to play in this build. Stairwells to later floors are
// generated and found, but sealed.
#define OPEN_FLOORS     1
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
            pool.insert(pool.begin() + random2(pool.size() + 1), "scrapyard");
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
        const int want = f == 1 ? 6 : f >= WORLD_FLOORS ? 3 : f == 4 ? 4 : 5;
        const int n = min((int)pool.size(), want);
        pool.resize(n);
        previous = pool;

        // Regional layout: districts grow as a connected cluster on a 3x3
        // grid of regions; neighbouring regions are where connections run.
        vector<coord_def> cell(n);
        cell[0] = coord_def(random2(3), random2(3));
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

        // Maps of each district, joined by its own streets or tunnels.
        const int first_map = maps.size();
        vector<vector<int>> dmaps(n);
        for (int k = 0; k < n; ++k)
        {
            int nm = 1 + (x_chance_in_y(2, 3) ? 1 : 0);
            if (pool[k] == "settlement")
                nm = 2;
            else if (f == 1)
                nm = 2 + (one_chance_in(3) ? 1 : 0);
            if (f >= 2 && nm == 2 && one_chance_in(4))
                nm = 3;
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
            // district's other maps are ways around it.
            maps[dmaps[k][random2(nm)]].flags |= WMAP_BOSS;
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
                for (int m : order)
                    if (maps[m].dist != maps[d1].dist && dist[m] * 2 >= dist[d1])
                    {
                        pending_descents.push_back(m);
                        break;
                    }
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

    // The builder's stairs and hatches are connected to the whole level:
    // reuse their spots, spread apart.
    vector<coord_def> spots;
    for (rectangle_iterator ri(1); ri; ++ri)
    {
        const dungeon_feature_type f = env.grid(*ri);
        if (feat_is_stone_stair(f) || f == DNGN_ESCAPE_HATCH_DOWN
            || f == DNGN_ESCAPE_HATCH_UP)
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
                if (_entrance_spot_ok(*ri))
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
    for (const coord_def &c : spots)
        if (feat_is_stair(env.grid(c)) || feat_is_escape_hatch(env.grid(c)))
            env.grid(c) = DNGN_FLOOR;

    CrawlHashTable &pos = env.properties[LVL_LINKS].get_table();
    for (size_t i = 0; i < chosen.size(); ++i)
    {
        env.grid(chosen[i]) = need[i].second;
        pos[need[i].first] = _pos_code(chosen[i]);
    }
    // The shaft drops the crawler into a quiet corner: hostile locals near it
    // are moved elsewhere on the map (they are still around), so the first
    // turns are for getting bearings, not a fight with bare hands.
    if (m == 0 && pos.exists(START_LINK))
        _quiet_arrival(_pos_decode(pos[START_LINK].get_int()));
    dce_district_encounters();
    dce_mark_owned_goods();
}

static void _quiet_arrival(const coord_def &shaft)
{
    const int QUIET = 9;      // nothing hostile this close
    const int DEN = 20;       // venomous hunters keep at least this far off
    vector<coord_def> far;
    for (rectangle_iterator ri(1); ri; ++ri)
        if (grid_distance(*ri, shaft) > QUIET + 3 && env.grid(*ri) == DNGN_FLOOR)
            far.push_back(*ri);
    shuffle_array(far);
    for (monster_iterator mi; mi; ++mi)
    {
        monster &mons = **mi;
        if (mons.attitude != ATT_HOSTILE || dce_boss_rank(mons))
            continue;
        // Nobody noticed the crawler drop in: the locals are resting.
        mons.behaviour = BEH_SLEEP;
        const bool venomous = mons_genus(mons.type) == MONS_ADDER
                              || mons.type == MONS_BLACK_MAMBA;
        const int keep = venomous ? DEN : QUIET;
        if (grid_distance(mons.pos(), shaft) > keep)
            continue;
        for (size_t i = 0; i < far.size(); ++i)
        {
            if (actor_at(far[i]) || !monster_habitable_grid(&mons, far[i])
                || grid_distance(far[i], shaft) <= keep)
            {
                continue;
            }
            mons.move_to(far[i], MV_INTERNAL);
            far.erase(far.begin() + i);
            break;
        }
    }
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
         "registered. Access is sealed for this season. Floor 1 is all "
         "there is, crawler; make it count.", dce_map_floor(b));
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

void dce_world_arrived()
{
    const int m = dce_world_map(level_id::current());
    if (m < 0)
        return;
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
