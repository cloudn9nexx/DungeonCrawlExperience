// The sponsor's desk (Milestones 04–05 experiment): the news since the last
// visit. The roster, the auction and the offer are the office screen's own
// controls (hub.ts); this story only tells what happened.
// Original text for this project (GPL-2.0-or-later). Compiled to
// sponsor.ink.json by scripts/compile-ink.mjs; tests check they match.
//
// In (set by sponsor-state.ts before the story starts):
VAR runs = 0            // crawlers sponsored so far
VAR credits = 0         // in the account
VAR last = ""           // what the last crawler did with the Heartstone
VAR last_name = ""
VAR last_fate = ""      // "dead", "alive", "quit", "out" or ""
VAR gained = 0          // views the last crawler drew
VAR crew_killed = 0     // Lamplighters the last crawler killed

-> desk

=== desk ===
{ runs == 0:
    Your sponsor licence came through. The crawl feeds are full of people from Earth who fell into the dungeon and are still alive down there. Slots open on the ones people watch.
    Bid for a crawler's slot. Winning buys you their attention, not their obedience: you can send boxes when the audience is watching, and a short note. What they do is up to them.
    -> END
}
{ last:
- "sent_board": {last_name} sent the Heartstone up to the Assay Board.
- "sent_lamp": {last_name} sent the Heartstone to the Lamplighters' drop.
- "vented": {last_name} vented the reactor. The river runs clear.
- "attuned": {last_name} bonded with the Heartstone.
- "primed": {last_name} let the Heartstone loose and never got it out.
- else: {last_name} never touched the Heartstone.
}
{ last_fate:
- "dead": {last_name} died down there. Their name goes on your wall.
- "alive": {last_name} is still crawling.
- "quit": {last_name} gave up.
- "out": {last_name} walked out of the dungeon.
}
{ gained > 0: The feeds counted {gained} new views for {last_name}. }
{ crew_killed > 0: The Lamplighters know whose crawler killed their people. }
{credits} credits in the account.
-> END
