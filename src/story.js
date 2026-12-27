// The season story: a light thread that runs through Brindle Street.
//
// Every item has a chapter, centred on its neighbour, which unlocks the first
// time you finish a game with them (daily or practice), so it can be read in
// any order. Milestone chapters carry the main thread and unlock as you meet
// more neighbours. Story text never contains digits and never changes prices.
//
// A line's `who` is a scenario id (that neighbour speaks), NARRATOR.id, or 'you'.
//
// How the season fits together, for whoever edits it next:
//   The corner clock stopped at twenty to seven, and the Long Table supper
//   can't start until it strikes seven. Chapters only ever hold observations
//   (a theory, a sound on Sunday mornings, a record left on a doorstep), so
//   they read correctly before or after any milestone. The four milestones do
//   the revealing, in order: the clock is wound by hand (6); Bev's brother
//   Wendell wound it, and gave every new neighbour his own record (12); the
//   key can't be found (18); it was in the copy he kept for "whoever comes
//   next", which is the player (24).

export const NARRATOR = {
  id: 'narrator',
  name: 'Opal Quince',
  look: { skin: 5, hair: 'afro', hairColor: '#d8d8d8', accessory: 'glasses', facialHair: 'none', top: 'sweater', topColor: '#a8324a', age: 'older' },
  bio: "Runs Quince's, the shop on the corner, and writes the Brindle Bugle, a weekly newsletter that comes out whether or not anything happened. Knows what everyone buys and draws no conclusions aloud.",
};

export const SEASON = {
  title: 'Twenty to Seven',
  premise: "The corner clock on Brindle Street stopped at twenty to seven, and by tradition the Long Table supper can't begin until it strikes the hour. Everyone has a theory. Nobody has an answer. You're new here, furnishing a life one deal at a time, and it is slowly becoming your problem.",
  chapters: {
    civic: {
      title: 'Kick-Off',
      lines: [
        { who: 'narrator', text: "Dana runs the Badgers through their drills on the green behind my shop. I can report that the cones are winning." },
        { who: 'civic', text: "We used to kick off when the corner clock struck. Now every match starts at twenty to seven, and for once nobody's late." },
        { who: 'civic', text: "My theory is a football. Not one of ours. All right, probably one of ours." },
        { who: 'narrator', text: "Theory filed. The Bugle notes there is no dent in the clock face, and that Dana has stopped looking at it directly." },
      ],
    },
    roadbike: {
      title: 'Oil and Faith',
      lines: [
        { who: 'roadbike', text: "A clock is a bicycle that stays put. Gears, a spring, a little oil. I explained this to Victor and he had to sit down." },
        { who: 'omega', text: "It is not a bicycle, Marco." },
        { who: 'roadbike', text: "I repainted that clock post last summer. Two scuffs at the base, a stride apart, worn right through the old paint. Ladder feet." },
        { who: 'roadbike', text: "I painted over them. They were back within the month. Then, this spring, they stopped coming back." },
        { who: 'narrator', text: "The Bugle wonders, idly, who on this street owns a stepladder and an early alarm." },
      ],
    },
    couch: {
      title: 'Open Return',
      lines: [
        { who: 'narrator', text: "Priya's flat is mostly cardboard now. She is selling, donating or abandoning everything that won't fit in a van." },
        { who: 'couch', text: "Except this. It was on the doormat the day I moved in. No note. A record called 'Keep Good Time'. I don't even own a player." },
        { who: 'couch', text: "It's riding up front with me. You don't sell the first nice thing a place does for you." },
        { who: 'narrator', text: "She has already booked a train back for the Long Table, whenever that turns out to be. Open return. Wise." },
      ],
    },
    macbook: {
      title: 'The Empty Cell',
      lines: [
        { who: 'narrator', text: "Jordan keeps a spreadsheet of what things are worth. Laptops, bicycles, the till in my shop. I have asked not to be told." },
        { who: 'macbook', text: "There's one row I can't fill in. A record that turned up on my step the day I moved in. 'Keep Good Time', by the Halfpenny Hours." },
        { who: 'macbook', text: "No barcode. No listing anywhere. I have searched in ways I'm not proud of. Officially, it doesn't exist." },
        { who: 'macbook', text: "So I typed 'priceless' in the cell. Tyler says that isn't a number. Tyler is correct, and I'm leaving it." },
      ],
    },
    strat: {
      title: 'Track Two',
      lines: [
        { who: 'strat', text: "First week here, I come home and there's a record on the step. No note. 'Keep Good Time'. Old soul thing, nobody I'd heard of." },
        { who: 'strat', text: "Track two has this guitar line. Took me a month to get it under my fingers. It's the reason I play the way I play." },
        { who: 'records', text: "Play it for me, would you? The second one. I haven't heard that tune done live in years." },
        { who: 'narrator', text: "Rae played it. Bev listened with her eyes shut and tapped the time on my counter, a shade ahead of the beat, the way dancers do." },
      ],
    },
    omega: {
      title: 'Four Minutes',
      lines: [
        { who: 'omega', text: "For the record, that clock was never accurate. It ran four minutes slow. Every day, for the eleven years I have lived here." },
        { who: 'omega', text: "Not three. Not five. I set my watch against it each morning and subtracted. Consistency of that kind is its own form of precision." },
        { who: 'roadbike', text: "You could have just fixed it." },
        { who: 'omega', text: "One does not correct a public clock, Marco. One writes to the council. I wrote nine times." },
        { who: 'narrator', text: "The council replied once, to say the clock was not theirs. Victor has kept the letter. It is, he tells me, four lines long." },
      ],
    },
    records: {
      title: 'Not That One',
      lines: [
        { who: 'records', text: "Wendell had two hundred records and an opinion about every one. Some he bought twice. One he seems to have bought forty times." },
        { who: 'narrator', text: "Bev lifts a single sleeve out of the crate before anyone can look, and sets it on the garage shelf beside a trophy." },
        { who: 'records', text: "Not that one, love. That one's spoken for. I just don't know who by yet." },
        { who: 'records', text: "He was always first out at the Long Table. Carried the end table by himself. Wouldn't be helped. Wouldn't be thanked." },
      ],
    },
    peloton: {
      title: 'Gravy at Seven',
      lines: [
        { who: 'narrator', text: "Every evening Chris and Gravy pass my window at the speed of a thoughtful glacier." },
        { who: 'peloton', text: "He used to howl along when the clock struck seven. Every night. I apologised to the whole street. Turned out people liked it." },
        { who: 'peloton', text: "Now he sits under the clock at seven and waits. Looks up. Looks at me. Like I've forgotten to pay a bill." },
        { who: 'narrator', text: "The Bugle has received no complaints about the howling, and four enquiries about when it will resume." },
      ],
    },
    dj: {
      title: 'Last Song',
      lines: [
        { who: 'dj', text: "Every wedding, I close with the same track. Nobody knows it. Everybody dances. It's called 'Keep Good Time'." },
        { who: 'dj', text: "Found it on my doorstep the day I moved in. No note. I assumed a fan. I had lived here four hours." },
        { who: 'gown', text: "They were going to play it at mine. Then I eloped, and Nova became the only DJ in history to be stood up by a bride." },
        { who: 'dj', text: "I played it anyway. Empty hall, full lights. It still worked." },
      ],
    },
    kayak: {
      title: 'No Nest',
      lines: [
        { who: 'teardrop', text: "Stopped clock? Saw it in a desert town once. Turned out to be a wren's nest in the works. I'll bet you a slice of pie." },
        { who: 'kayak', text: "So I checked. Twenty minutes with the binoculars from Opal's step. No nest. No birds at all, which I took personally." },
        { who: 'kayak', text: "But there's a little door in the side of the case, and its hinges are shiny. Everything else up there is green with age." },
        { who: 'narrator', text: "Sam P. wrote it in the waterproof notebook, between a heron and a disappointing gull. Walt says the bet stands on a technicality." },
      ],
    },
    gamingpc: {
      title: 'Have You Tried',
      lines: [
        { who: 'gamingpc', text: "It's the power supply. It's always the power supply. Give me a multimeter and ten minutes." },
        { who: 'macbook', text: "You said that about my doorbell." },
        { who: 'gamingpc', text: "And I was right about your doorbell. Anyway, I went looking for where the clock plugs in. Followed the post all the way down." },
        { who: 'gamingpc', text: "There's no cable. No conduit, no junction box, nothing. So either it's wireless, which, no, or I have follow-up questions." },
        { who: 'narrator', text: "Theory filed, with an asterisk. Tyler's nan, consulted by telephone, suggests turnips. I believe she misheard the question." },
      ],
    },
    lease: {
      title: 'The File',
      lines: [
        { who: 'narrator', text: "Ms. Alvarez keeps a file on everything attached to her building. The clock post is bolted to her corner, so the clock has a file." },
        { who: 'lease', text: "Here. A council quote to convert the clock to electric, older than I am. Stamped across it: 'Cancelled. Resident objects.'" },
        { who: 'lease', text: "Which resident, it does not say. But somebody on this street once looked at a perfectly good offer of electricity and said no, thank you." },
        { who: 'narrator', text: "She also found the clock in the building's insurance schedule. Under 'maintained by', someone has typed: 'arrangements in place'." },
      ],
    },
    jacket: {
      title: 'Deep Pockets',
      lines: [
        { who: 'jacket', text: "I remember what everyone on this street has bought from me. It's a curse. Rosa: gloves. Priya: far too much. Bev's brother: one chore coat." },
        { who: 'jacket', text: "He tried on six. Kept pushing his fist into the pockets. Said he needed them deep, 'for something heavy'. Wouldn't say what." },
        { who: 'jacket', text: "Paid in exact change and wore it out of the shop. That was a Saturday. He said he'd want it first thing in the morning." },
        { who: 'narrator', text: "Lou says you can tell everything about a person from what they carry. Then they looked at my cardigan pockets and declined to elaborate." },
      ],
    },
    espresso: {
      title: 'First Shot of Sunday',
      lines: [
        { who: 'espresso', text: "I pull the first shot at six on Sundays, window open, whole street asleep. It's the best coffee of the week and nobody sees it." },
        { who: 'espresso', text: "And every Sunday there was this sound from the corner. Click, click, click, slow. Like somebody grinding very large pepper." },
        { who: 'espresso', text: "I timed my shot to it for two years. Then in spring it stopped, and I've been pulling them long ever since." },
        { who: 'narrator', text: "Hana brought me a cup to demonstrate. It leaned to the left. The coffee was superb. I did not mention the cup." },
      ],
    },
    drone: {
      title: 'Light Wind, Ladder',
      lines: [
        { who: 'narrator', text: "Kenji's flight log is the most reliable publication on Brindle Street. I say that as the editor of the other one." },
        { who: 'drone', text: "I fly at dawn, when the air is still. Read the Sunday entries. 'Light wind, clear, ladder at the corner.' 'Calm, mist, ladder at the corner.'" },
        { who: 'drone', text: "Every Sunday. I never filmed who was on it. It would have felt like filming someone at prayer." },
        { who: 'drone', text: "The last entry with the ladder is from spring. After that I only wrote the wind." },
      ],
    },
    ninja: {
      title: 'The Quiet Sunday',
      lines: [
        { who: 'ninja', text: "I can tell you the week it stopped. I'd ridden home early for the send-off for Bev's brother. Whole street in good coats." },
        { who: 'ninja', text: "The Sunday after, I rolled in at dusk and checked the corner like I always do. Twenty to seven. Next morning: twenty to seven." },
        { who: 'ninja', text: "I put it on the postcard to my abuela. She wrote back: 'A clock that stops is waiting for someone.' She is never wrong. It's exhausting." },
        { who: 'narrator', text: "Rosa parks at the end of the Long Table every year, so the end of the table is wherever Rosa parks. We've kept her space." },
      ],
    },
    gown: {
      title: 'Two Plates',
      lines: [
        { who: 'gown', text: "We eloped on the day of last year's Long Table. Didn't realise. Came home married, and the whole street was eating without us." },
        { who: 'gown', text: "Opal had kept us two plates and never said a word. So this year we're doing it properly. I've been practising a rice dish since spring." },
        { who: 'couch', text: "She has made it eleven times. I have eaten it eleven times. It was perfect by the third." },
        { who: 'narrator', text: "The rule is older than my shop: supper starts when the corner clock strikes seven. Amara checks it every evening, in case it has changed its mind." },
      ],
    },
    teardrop: {
      title: "Clock's Fine",
      lines: [
        { who: 'teardrop', text: "Forty years on the road, and I rang Wendell from a payphone at every state line. Told him the whole trip. He never once hurried me." },
        { who: 'teardrop', text: "And he signed off the same way every time. Two words. 'Clock's fine.' I figured it was a joke I'd missed the start of." },
        { who: 'pinball', text: "Wasn't a joke. Wendell didn't make jokes. He made statements you laughed at later." },
        { who: 'teardrop', text: "I bring the same folding chairs to every Long Table. He always took the one with the bad leg, so nobody else had to." },
      ],
    },
    ae1: {
      title: 'Forty Puddles',
      lines: [
        { who: 'ae1', text: "So the thing about a puddle is that it meters for the sky, not the street, which means you have to... sorry. The point is the clock." },
        { who: 'ae1', text: "The corner floods when it rains, and the clock lands right in it. I have forty frames of that one puddle, going back two winters." },
        { who: 'ae1', text: "Early rolls: ten past nine, half past four, noon. Then one roll from spring, and after that every single frame says twenty to seven." },
        { who: 'lease', text: "She pinned the contact sheets up in my stairwell. I allowed it. It is the first time my tenants have agreed on when something happened." },
      ],
    },
    desk: {
      title: 'A Coaster With Liner Notes',
      lines: [
        { who: 'desk', text: "Three years of working from home, and that desk has seen things. Mostly me, eating lunch standing up and calling it a meeting." },
        { who: 'peloton', text: "Show them what you use as a coaster." },
        { who: 'desk', text: "It's a record. It was on my step when I moved in and I don't own a turntable. 'Keep Good Time'. It keeps good coffee rings." },
        { who: 'desk', text: "I did read the back once. The band thanks 'everyone on the street'. Doesn't say which street. Bit vague, for a thank-you." },
        { who: 'narrator', text: "Devon's hot sauce is barred from the Long Table after last year, pending an inquiry. The inquiry is Gus, and he is not ready to talk." },
      ],
    },
    ebike: {
      title: 'The Tie-Break',
      lines: [
        { who: 'ebike', text: "Quiz night, tie-break. 'Who is responsible for the Brindle Street clock?' Forty people in the Anchor and not one hand." },
        { who: 'ebike', text: "So I rang the council on my lunch break. They say it belongs to the street. I asked the street. The street says the council." },
        { who: 'civic', text: "Our team wrote 'the moon'. We got half a point for confidence." },
        { who: 'narrator', text: "Farah has started a folder. It has tabs. If this clock has an owner, they should know that she is coming, and that she is organised." },
      ],
    },
    switch: {
      title: 'Twenty Minutes from Supper',
      lines: [
        { who: 'switch', text: "Okay, explain it again. The street has a whole dinner planned, and nobody will eat it because a clock says twenty to seven." },
        { who: 'narrator', text: "Supper starts when the corner clock strikes seven. It always has. Technically, we have been twenty minutes from supper since spring." },
        { who: 'switch', text: "Longest twenty minutes of my life. I've made the empanada filling four times. I keep eating it." },
        { who: 'lease', text: "He has. The stairwell smells wonderful and I have raised no objection." },
        { who: 'switch', text: "Can't somebody just say 'bong'? I'll say it. I'll say it right now." },
      ],
    },
    pinball: {
      title: 'Early Start',
      lines: [
        { who: 'pinball', text: "It's stuck. Things stick. You open it up, you thump it in the right place, it goes. I've fixed nine machines that way." },
        { who: 'omega', text: "You have also broken two." },
        { who: 'pinball', text: "Saturday cards, it was me, Walt and Bev's brother. Wendell always folded by ten. 'Early start,' he'd say." },
        { who: 'pinball', text: "Man had been retired ten years. Early start for what? I never asked. You don't question a man who has just let you win." },
        { who: 'narrator', text: "On his shoulder, Duchess whistled something that was not the pinball theme. Gus says she picks tunes up off the street. He couldn't say whose." },
      ],
    },
    telescope: {
      title: 'The Whistler',
      lines: [
        { who: 'telescope', text: "At five in the morning it's just me and Saturn. Did you know the rings might be younger than sharks? Sorry. That isn't the story." },
        { who: 'telescope', text: "On Sundays, just before dawn, somebody used to walk down the street whistling. Same tune every week. Slow, a bit soulful." },
        { who: 'telescope', text: "I never looked. You don't point a telescope at a neighbour. But I'd know that tune anywhere, and I haven't heard it since spring." },
        { who: 'espresso', text: "Hum it for me?" },
        { who: 'narrator', text: "Leila hummed it. Hana didn't know it. But across the shop, Gus's budgie lifted her head and joined in, slightly flat." },
      ],
    },
  },
  milestones: [
    {
      at: 6,
      title: 'What Victor Found',
      lines: [
        { who: 'narrator', text: "Six neighbours met, which on Brindle Street means you now get dragged to meetings. Agenda: the clock. Refreshments: Hana's coffee, in cups of her own making." },
        { who: 'gamingpc', text: "There's no cable going in, so it's a battery. A big one. I stand by the general direction of my theory." },
        { who: 'pinball', text: "It's stuck. Thump it." },
        { who: 'omega', text: "Nobody is thumping anything. I have brought a screwdriver, and I intend to look." },
        { who: 'narrator', text: "He opened the little door in the side of the case. No wires. No motor. One mainspring, one square winding post, and a great many pencil marks." },
        { who: 'omega', text: "A tally. One stroke a week, all in the same hand, running back under the paint. This clock has been wound by hand, every week, for decades." },
        { who: 'narrator', text: "That ruled out most of the theories on file. Nobody withdrew one. But the street went home with a better question: whose pencil?" },
      ],
    },
    {
      at: 12,
      title: 'Keep Good Time',
      lines: [
        { who: 'narrator', text: "Twelve neighbours now. In the end it was Jordan who cracked it, by trying to work out what a record was worth." },
        { who: 'macbook', text: "It was on my step the day I moved in. No barcode, no listing. So I asked the street: has anyone else got 'Keep Good Time'?" },
        { who: 'strat', text: "Wait. Yours was on the step too? I learned to play off that record." },
        { who: 'narrator', text: "Then Nova had one. And Devon. By the time Mateo's empanadas ran out, every household on the street had put the same sleeve on my counter." },
        { who: 'ae1', text: "Has nobody looked at the back? There's a photo. A young man under the corner clock, holding up a brass key the size of a spoon." },
        { who: 'records', text: "That's Wendell. That's my brother. He had five hundred pressed and sold eleven. The rest he's been leaving on doorsteps for forty years." },
        { who: 'records', text: "He made me swear. Said a welcome is better when there's nobody to thank. I never knew about the clock, though. Sundays. Of course it was Sundays." },
        { who: 'narrator', text: "So now we know whose pencil. What nobody has seen since spring is a brass key the size of a spoon." },
      ],
    },
    {
      at: 18,
      title: 'The Great Key Hunt',
      lines: [
        { who: 'narrator', text: "Eighteen neighbours, and the Bugle can confirm the most thorough search in the history of Brindle Street. Every drawer. Every coat. One hedge, twice." },
        { who: 'civic', text: "The Badgers swept the green in a line. We found three footballs, a shin pad and somebody's retainer. No key." },
        { who: 'drone', text: "I flew the rooftops at dawn. Gutters, ledges, the top of the clock. Logged: light wind, good visibility, nothing brass." },
        { who: 'jacket', text: "I remembered the chore coat I sold him. Deep pockets, 'for something heavy'. Bev found it on its hook. In the pockets: one mint." },
        { who: 'roadbike', text: "So Victor measured the winding post, and I filed a new key from his numbers. It was beautiful work. Even he said so." },
        { who: 'omega', text: "It turned a quarter and stopped. The original has a notch we cannot see. I am obliged to say that Marco's filing was not the problem." },
        { who: 'records', text: "There's one copy he never gave away. It isn't in the crate. He wrote on the sleeve: 'For whoever comes next.' I haven't had the heart to open it." },
        { who: 'narrator', text: "Everyone turned, quite slowly, to look at the newest person on Brindle Street. Bev says not yet. You haven't met everybody. He'd have wanted you introduced." },
      ],
    },
    {
      at: 24,
      title: 'Four Minutes Late',
      lines: [
        { who: 'narrator', text: "That's everyone. Twenty-four doors, twenty-four hellos. Bev was waiting outside my shop with a record under her arm and the whole street behind her." },
        { who: 'records', text: "Go on, love. It's yours. You're who came next." },
        { who: 'narrator', text: "Inside the sleeve: a brass key the size of a spoon, and a note in pencil. 'It runs four minutes slow. Leave it. It gives people time to get there.'" },
        { who: 'you', text: "Which way do I turn it?" },
        { who: 'narrator', text: "Victor said clockwise. Marco said gently. Gus said not to thump it, which from Gus is practically a blessing. You turned it. Click, click, click." },
        { who: 'narrator', text: "It struck seven. Gravy howled along. The tables were out before the last chime, and Nova dropped the needle on 'Keep Good Time' while Bev taught Walt to jive." },
        { who: 'teardrop', text: "My knees have lodged a complaint. I've overruled them." },
        { who: 'narrator', text: "The Bugle is pleased to report that supper started on time, four minutes late. You're on the winding rota now. Sundays, before anyone's up. Welcome home." },
      ],
    },
  ],
};

/** Chapters unlocked by the neighbours a player has met, in the order given. */
export function unlockedChapters(metIds) {
  return metIds.filter((id) => SEASON.chapters[id]).map((id) => ({ id, ...SEASON.chapters[id] }));
}

/** Milestones reached after meeting `count` neighbours, and the next one to aim for. */
export function milestoneProgress(count) {
  const reached = SEASON.milestones.filter((m) => count >= m.at);
  const next = SEASON.milestones.find((m) => count < m.at) || null;
  return { reached, next: next ? { at: next.at, title: next.title } : null };
}
