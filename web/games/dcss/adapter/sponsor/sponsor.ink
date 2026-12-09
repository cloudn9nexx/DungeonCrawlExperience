// The sponsor's office on Brindle Quay (Milestone 04 experiment).
// Original text for this project (GPL-2.0-or-later). Compiled to
// sponsor.ink.json by scripts/compile-ink.mjs; tests check they match.
//
// In (set by sponsor-state.ts before the story starts):
VAR runs = 0            // crawlers backed so far
VAR debt = 300          // owed to the Assay Board, in crowns
VAR credits = 60        // crowns in the till
VAR board = 0           // standing, -3..3
VAR lamp = 0
VAR quay = 0
VAR last = ""           // what the last crawler did with the Heartstone
VAR last_name = ""
VAR last_fate = ""      // "dead", "alive", "quit" or ""
VAR crew_last = ""      // what became of the Lamplighters last time
VAR warrant = false     // the Board offers a warrant code
// Out (read back when the story ends):
VAR patron = ""
VAR recruit = ""
VAR aid = ""

-> office

=== office ===
{ runs == 0:
    Tallow & Daughter, Salvage and Pawn. Third generation, last of the line, and the Assay Board's letter on the counter says the shop is theirs at the end of the month unless {debt} crowns appear.
    Below the town the Kettleworks has reopened to licensed crawlers. You hold one sponsorship writ. Back a crawler, and whatever they bring out of the Works is partly yours.
    -> patrons
}
-> news

= news
~ temp paid = false
{ last:
- "sent_board": The Board's clerk came by with a receipt for the Heartstone and a thinner debt notice. {last_fate == "dead": {last_name} did not come back up to see it.}
  ~ paid = true
- "sent_lamp": A lamp burned in your window all night: the Lamplighters' thanks for the Heartstone. Their coin is good. The Board's clerk did not come by.
  ~ paid = true
- "vented": The river ran clear this morning. The Quay folk left bread and a purse on your step. The Assay Board has written you a cold letter about its lost reactor.
- "attuned": Word is {last_name} bonded with the Heartstone and walked deeper with lightning in their hands. Nobody paid you for that.
- "primed": The Heartstone was loose in the Works and never reached the lift. Somebody else will find it now.
- else: {last_name} never reached the Heartstone.
}
{ last_fate:
- "dead": {last_name} died in the dark. Their name goes on the wall behind the counter. If their pack is still down there, your next crawler might find it.
- "alive": {last_name} went on past the Downshaft. Sometimes a postcard comes up the lift.
- "quit": {last_name} gave up the writ and walked away.
}
{ crew_last == "gone": The Lamplighters buried their own this week. They know whose crawler did it. }
{ debt <= 0:
    The debt is paid. The shop is yours outright. The writ in your drawer still works, if you want to keep backing crawlers.
- else:
    {debt} crowns still owed. {credits} in the till.
}
-> patrons

=== patrons ===
Who are you working for this time?
* { board > -2 } [The Assay Board: deliver the Heartstone by freight lift.]
    ~ patron = "board"
    The Board's commissioner stamps your writ. "Intact, by the lift. Paid against your debt."
    -> recruits
* { lamp > -2 } [The Lamplighters: get the Heartstone to their drop.]
    ~ patron = "lamp"
    Orrin Lisk's runner leans on your counter. "Send it our way. We pay at once, and in kind."
    -> recruits
* { quay > -2 } [The Quay petition: shut the reactor down.]
    ~ patron = "quay"
    Mother Tarn counts coins onto the counter. "Every well on the Quay tastes of copper. Make it stop."
    -> recruits
* { board <= -2 && lamp <= -2 && quay <= -2 } [Nobody will hire you. Back a crawler on spec.]
    ~ patron = "none"
    -> recruits

=== recruits ===
Three crawlers answered your notice.
* [Marrow Tench — ex-stoker, Mountain Dwarf Fighter. Knows the Works' locks and labels.]
    ~ recruit = "marrow"
    "Twelve years stoking the second boiler," Marrow says. "I know where the bodies are. Some of them I knew."
* [Ysolde Vane — disgraced surveyor, Human Air Elementalist. Lightning to hand.]
    ~ recruit = "ysolde"
    "The Board threw me out for reading the wrong ledger," Ysolde says. "I would like to read the rest."
* [Pell Okoro — street runner, Kobold Brigand. The Lamplighters owe her.]
    ~ recruit = "pell"
    "Orrin's crew won't knife me," Pell says. "Probably. And I can open most things."
- -> aid_choice

=== aid_choice ===
What can you afford to send down with them?
* [Schematics — the Works' plans: full map, every control labelled.]
    ~ aid = "schematics"
* [Supply beacon — a crate dropped on call at the arrival pad. Loud.]
    ~ aid = "beacon"
* [Escort — Tobin Reeve, a Quay warden, walks in beside them.]
    ~ aid = "escort"
* { warrant } [Board warrant — a security code that opens the sealed archive quietly.]
    ~ aid = "warrant"
- -> stake

=== stake ===
You sign the writ. The lift cage drops into the dark with your crawler in it.
-> END
