// The people of Brindle Street: one neighbour for each of the 24 items.
//
// Each entry is keyed by the scenario id in scenarios.js, whose seller.name
// stays the neighbour's name. Nothing here touches money: the bio, the secret
// and the lines are flavour, and the price guard in engine.js still decides
// every number. Text in this file must not contain digits, so a line can never
// be mistaken for a price.
//
// look     how public/art.js draws them (see LOOK below for allowed values)
// bio      who they are, shown in the journal once you've met them
// tell     a clue to their secret, shown after you meet them
// secret   cues: whole words or phrases (lowercase) that, said in a message,
//          show you know them; reveal: what they say when you do
// neighbors  scenario ids of the neighbours they mention
// catch    what they say when a deal closes
// walkLine what they say when you walk away

/** The values public/art.js knows how to draw. */
export const LOOK = {
  skin: [0, 1, 2, 3, 4, 5],
  hair: ['short', 'long', 'bun', 'curly', 'bald', 'buzz', 'ponytail', 'afro', 'wavy', 'bob', 'mohawk', 'braids'],
  accessory: ['none', 'glasses', 'sunglasses', 'cap', 'beanie', 'earrings', 'headphones', 'bandana', 'scarf', 'hat'],
  facialHair: ['none', 'beard', 'mustache', 'stubble'],
  top: ['tee', 'hoodie', 'collar', 'apron', 'jacket', 'sweater', 'overalls'],
  age: ['young', 'adult', 'older'],
};

export const CAST = {
  // Dana coaches the street's under-tens and has run out of car.
  civic: {
    look: { skin: 5, hair: 'ponytail', hairColor: '#2a1a12', accessory: 'cap', facialHair: 'none', top: 'jacket', topColor: '#2f5d8a', age: 'adult' },
    bio: "Coaches the street's under-tens and has finally run out of car. The Civic was her first and only, but it can't seat eleven children and a net of footballs. She has tried.",
    tell: "Orange cones on the back seat, a whistle on the keyring, and a 'Go Badgers' sticker she swears will peel off.",
    secret: {
      cues: ['badgers', 'cones', 'football team'],
      reveal: "You know the Badgers? We lost every match last season and had the best half-time oranges in the league. I regret nothing.",
    },
    neighbors: ['ebike', 'switch', 'peloton'],
    catch: "Deal. Be good to her. She likes the slow lane and hates speed bumps.",
    walkLine: "That's fine. I've waved off two already this week. My arm's warmed up.",
  },

  // Marco restores one steel bike a year and argues with Victor about precision.
  roadbike: {
    look: { skin: 2, hair: 'curly', hairColor: '#1e1a17', accessory: 'none', facialHair: 'mustache', top: 'apron', topColor: '#5d6b2f', age: 'adult' },
    bio: "Restores one steel bike every spring in a shed that smells of oil and orange peel. The shed holds six and a seventh is already on the stand, so the Peugeot has to go.",
    tell: "Whistles opera while truing a wheel, and calls the Peugeot Josephine when he thinks no one can hear.",
    secret: {
      cues: ['josephine', 'opera', 'soprano'],
      reveal: "Who told you about Josephine? Fine. Every bike gets a soprano's name. She earned hers on the first hill, singing all the way up.",
    },
    neighbors: ['omega', 'ebike'],
    catch: "Shake on it. Keep her oiled, or she'll tell me.",
    walkLine: "Go on, then. Steel is patient. So am I, mostly.",
  },

  // Priya is leaving on Saturday for the coast.
  couch: {
    look: { skin: 3, hair: 'bun', hairColor: '#17120f', accessory: 'none', facialHair: 'none', top: 'tee', topColor: '#e0685a', age: 'adult' },
    bio: "Leaves on Saturday for the coast, where a small inherited shop is waiting. Everything that won't fit in the van is for sale, and the sofa lost that argument first.",
    tell: "Half the boxes in the hall are labelled 'kites'. The other half are labelled 'more kites'.",
    secret: {
      cues: ['kites', 'kite', 'kite shop'],
      reveal: "The kites! My aunt left me her kite shop by the sea. I've flown one since I was six and I still can't land it gracefully.",
    },
    neighbors: ['jacket', 'gown'],
    catch: "Sold! One less thing to carry down all those steps. Bless you.",
    walkLine: "Okay! It's here till Saturday. After that it's the van's problem.",
  },

  // Jordan is the street's help desk and knows what everything is worth.
  macbook: {
    look: { skin: 1, hair: 'wavy', hairColor: '#6b4a2b', accessory: 'glasses', facialHair: 'none', top: 'hoodie', topColor: '#1f8a8a', age: 'young' },
    bio: "Brindle Street's unofficial help desk, paid mostly in biscuits. Upgrades on a schedule, keeps every box, and can tell you what your own laptop is worth before you've finished asking.",
    tell: "The laptop arrives in a hand-knitted sleeve. Cable stitch. Jordan changes the subject fast.",
    secret: {
      cues: ['knitting', 'knitted', 'knit', 'cable stitch'],
      reveal: "All right, yes, I knitted the sleeve. Cable stitch is just an algorithm you can wear. The sleeve isn't part of the sale, though.",
    },
    neighbors: ['gamingpc', 'desk', 'drone'],
    catch: "Done. That's a fair number. I'll wipe it properly before you collect.",
    walkLine: "No worries. The numbers will say the same thing tomorrow.",
  },

  // Rae plays guitar in a three-piece above the launderette.
  strat: {
    look: { skin: 4, hair: 'long', hairColor: '#8a3b2a', accessory: 'beanie', facialHair: 'none', top: 'tee', topColor: '#7a2e3b', age: 'young' },
    bio: "Plays guitar in a three-piece that rehearses above the launderette, spin cycle permitting. The Strat is the nice one that stayed home; it's going so a bigger amp can move in.",
    tell: "Faded shirt for a band called the Porch Lights, who play the open mic at the Anchor. Rae is a third of them.",
    secret: {
      cues: ['porch lights', 'porchlights', 'open mic'],
      reveal: "You've heard of the Porch Lights? That makes nine of you. We're loud, we're free, and we're always done before anyone rings the council.",
    },
    neighbors: ['dj', 'records', 'ae1'],
    catch: "Sweet. Play it loud for me. The neighbours will adjust.",
    walkLine: "All good. It'll be here, staying in tune without you.",
  },

  // Victor is precise about everything except how he feels about his dahlias.
  omega: {
    look: { skin: 0, hair: 'short', hairColor: '#c9c9c9', accessory: 'glasses', facialHair: 'none', top: 'collar', topColor: '#1f2f4f', age: 'older' },
    bio: "Retired from a career he describes only as 'measurement'. Owns more watches than wrists, and is parting with the Seamaster to restore what he calls a defensible ratio.",
    tell: "Immaculate cuffs, soil under one thumbnail. He checks the forecast twice a day on behalf of his dahlias.",
    secret: {
      cues: ['dahlias', 'dahlia', 'allotment', 'flower show'],
      reveal: "So you know about the dahlias. Then you know I have come second at the flower show six years running. To a dentist. With a ruler.",
    },
    neighbors: ['roadbike', 'pinball', 'lease'],
    catch: "Agreed. A fair price, properly argued. Wear it. Do not keep it in a drawer.",
    walkLine: "As you wish. Good evening. The watch and I are in no hurry.",
  },

  // Bev has lived here longest and is clearing her brother Wendell's garage.
  records: {
    look: { skin: 1, hair: 'curly', hairColor: '#e6e1da', accessory: 'earrings', facialHair: 'none', top: 'sweater', topColor: '#b79ad6', age: 'older' },
    bio: "Has lived on Brindle Street longest and remembers everyone's first week. She's clearing her brother's garage one crate at a time, with a story for every record and tea for anyone who'll listen.",
    tell: "A jive trophy on the garage shelf reads 'Bev and Wendell, regional champions'. She still has the shoes.",
    secret: {
      cues: ['wendell', 'jive', 'dance trophy'],
      reveal: "Wendell and I won that jive trophy back when we could both still manage the lifts. He led. I let him think so.",
    },
    neighbors: ['strat', 'teardrop', 'dj'],
    catch: "Lovely. He'd be glad they're going somewhere with a decent needle.",
    walkLine: "That's all right, love. Come back for the tea, at least.",
  },

  // Chris gave up the bike and found a slower way to exercise.
  peloton: {
    look: { skin: 0, hair: 'buzz', hairColor: '#7a5a3a', accessory: 'none', facialHair: 'stubble', top: 'hoodie', topColor: '#8a96a8', age: 'adult' },
    bio: "Bought the bike in January with enormous confidence. Rode it until April, has avoided eye contact with it in the garage ever since, and would like the space and a little dignity back.",
    tell: "Swapped the bike for slow walks with a basset hound named Gravy, who stops to consider every lamp post.",
    secret: {
      cues: ['gravy', 'basset', 'basset hound'],
      reveal: "You've met Gravy? He walks at one speed and it isn't mine. Honestly, he's done more for my health than that bike ever did.",
    },
    neighbors: ['civic', 'desk', 'espresso'],
    catch: "Oh, thank goodness. I mean: great, deal. I'll even dust it.",
    walkLine: "Fair enough. It's not going anywhere. That's sort of the problem.",
  },

  // DJ Nova plays weddings at the weekend and a tougher room in the week.
  dj: {
    look: { skin: 5, hair: 'mohawk', hairColor: '#7b3fe4', accessory: 'headphones', facialHair: 'none', top: 'jacket', topColor: '#d1368a', age: 'adult' },
    bio: "Has played more than a hundred and fifty weddings and still gets butterflies before each one. Believes every dance floor has a single song that unlocks it, and that the job is finding it.",
    tell: "On weekdays the same big voice does story time at the library. The under-fives are a tougher crowd.",
    secret: {
      cues: ['story time', 'storytime', 'library', 'librarian'],
      reveal: "Busted. Weekdays I do story time at the library. Same voice, smaller dance floor, and the crowd naps halfway through my best material.",
    },
    neighbors: ['strat', 'gown', 'records'],
    catch: "Yes! It's a date. I'll bring the lights, you bring the good shoes.",
    walkLine: "No stress! If the date's still free, so am I. Go practise your twirl.",
  },

  // Sam P. keeps a waterproof notebook and a grudge against one bird.
  kayak: {
    look: { skin: 2, hair: 'wavy', hairColor: '#c79a5b', accessory: 'sunglasses', facialHair: 'stubble', top: 'jacket', topColor: '#d9622b', age: 'adult' },
    bio: "Has paddled every lake within a day's drive and keeps a waterproof notebook to prove it. Moving up to a sea kayak, mostly so the trip stories can get bigger.",
    tell: "Binoculars in the glovebox, a bird list in the notebook, and a three-summer grudge against one kingfisher.",
    secret: {
      cues: ['kingfisher', 'birdwatching', 'birding', 'binoculars'],
      reveal: "The kingfisher! Three summers I've paddled that bend. It waits until I put the camera away. I respect it enormously.",
    },
    neighbors: ['teardrop', 'telescope', 'ninja'],
    catch: "Deal! Send me a photo from the first lake. That's the only condition.",
    walkLine: "No problem. The water's not going anywhere. Neither is the boat, yet.",
  },

  // Tyler builds computers the way other people build model ships.
  gamingpc: {
    look: { skin: 0, hair: 'short', hairColor: '#3aa0c8', accessory: 'none', facialHair: 'none', top: 'hoodie', topColor: '#2a2a35', age: 'young' },
    bio: "Builds computers the way other people build model ships, then photographs the cables. This one is leaving because the next one is already in boxes all over his bedroom floor.",
    tell: "Benchmarks everything, then admits it mostly runs a cosy farming game with his nan. Her turnips are better.",
    secret: {
      cues: ['turnips', 'turnip', 'farming game'],
      reveal: "Okay, yes. Max settings, and I play a farming game with my nan every Sunday. Her turnips out-earn mine. She's ruthless.",
    },
    neighbors: ['macbook', 'switch'],
    catch: "Let's go! Good buy. I'll throw in the spare thermal paste.",
    walkLine: "Your call, man. The frame rate isn't getting any lower.",
  },

  // Ms. Alvarez runs the brick building at the top of the street, and its roof.
  lease: {
    look: { skin: 3, hair: 'bun', hairColor: '#3a302c', accessory: 'scarf', facialHair: 'none', top: 'collar', topColor: '#7b3f61', age: 'older' },
    bio: "Has managed the brick building at the top of Brindle Street for twenty years and knows which stair creaks. Prefers a tenant she knows to a stranger with references, and says so.",
    tell: "Tenants who renew get a jar from the rooftop. She keeps the hives herself and names each queen after an aunt.",
    secret: {
      cues: ['bees', 'beehives', 'hives', 'beekeeping', 'rooftop honey'],
      reveal: "Ah, you've noticed the bees. Three hives on the roof, each queen named for one of my aunts. They run a tighter building than I do.",
    },
    neighbors: ['omega', 'switch', 'ae1'],
    catch: "Wonderful. I'll send the paperwork. The honey comes in October.",
    walkLine: "Take your time. The offer stands, and so does the building.",
  },

  // Lou sells vintage from the front room and has heard every line.
  jacket: {
    look: { skin: 5, hair: 'bob', hairColor: '#e9e4d4', accessory: 'sunglasses', facialHair: 'none', top: 'jacket', topColor: '#4a3024', age: 'adult' },
    bio: "Runs a vintage shop out of their front room and can date a coat by its buttons. Has heard every haggling line ever spoken and keeps a private ranking of the best ones.",
    tell: "Skate bag by the door, bruise on one elbow. On Tuesdays the roller derby crowd calls them Loose Cannon.",
    secret: {
      cues: ['roller derby', 'derby', 'loose cannon', 'skates'],
      reveal: "Who told you about derby? Yes. Tuesdays I'm Loose Cannon, jammer for the Brindle Bruisers. That jacket has seen less action than my knees.",
    },
    neighbors: ['couch', 'ninja'],
    catch: "Sold. It looked better on you anyway, and I hate saying that.",
    walkLine: "Mm. Heard that one. It'll be gone by the weekend, darling.",
  },

  // Hana weighs her coffee and throws her own cups.
  espresso: {
    look: { skin: 1, hair: 'ponytail', hairColor: '#15110f', accessory: 'none', facialHair: 'none', top: 'apron', topColor: '#7fae8e', age: 'adult' },
    bio: "Weighs her coffee to the tenth of a gram and apologises to guests while doing it. A grander machine has arrived, and she'd like the Silvia to go to someone who'll talk to it nicely.",
    tell: "Serves every shot in a slightly wonky cup. She threw them herself at Thursday pottery and is proud of each.",
    secret: {
      cues: ['pottery', 'ceramics', 'kiln', 'wonky cup'],
      reveal: "You spotted the cups! Thursday pottery. Nothing I make is round, but coffee tastes better from a cup with opinions.",
    },
    neighbors: ['peloton', 'telescope'],
    catch: "Yay! Promise you'll warm the cup first. I'll write you instructions.",
    walkLine: "That's okay! Come by for a shot anyway. I can't drink it all.",
  },

  // Kenji logs every flight in pencil and scores the footage himself.
  drone: {
    look: { skin: 2, hair: 'buzz', hairColor: '#1c1c1c', accessory: 'cap', facialHair: 'none', top: 'jacket', topColor: '#4f6272', age: 'adult' },
    bio: "Logs every flight in pencil: date, wind, what the light was doing. Has never crashed and would like that noted. A bigger drone is on order, and the logbook has a fresh page ready.",
    tell: "Every flight video has the same soft cello underneath. The cellist is credited only as 'K'.",
    secret: {
      cues: ['cello', 'cellist', 'cello music'],
      reveal: "You listened to the soundtrack? That's me on the cello. I practise in the wardrobe, where the coats soften it. Thank you for noticing.",
    },
    neighbors: ['macbook', 'telescope', 'ae1'],
    catch: "Agreed. I'll note it in the log: sold, light wind, good buyer.",
    walkLine: "Understood. I'll log it as a near miss. No damage.",
  },

  // Rosa never skips the gear, and never skips a postcard.
  ninja: {
    look: { skin: 4, hair: 'braids', hairColor: '#2b1a12', accessory: 'bandana', facialHair: 'none', top: 'jacket', topColor: '#b3262e', age: 'adult' },
    bio: "Has ridden for fifteen years and never once skipped the gear, even to the corner shop. A bigger bike is waiting, and this one only goes to someone who promises to do the same.",
    tell: "Sends a postcard from the end of every long ride. Abuela Luz has a whole wall of them by now.",
    secret: {
      cues: ['postcards', 'postcard', 'abuela', 'luz'],
      reveal: "Abuela Luz gets a postcard from every ride. She's never sat on a motorbike and she still critiques my cornering from the photos.",
    },
    neighbors: ['jacket', 'kayak'],
    catch: "Deal. Helmet on, every time. I will know if you don't.",
    walkLine: "Okay. Ride safe, whatever you end up on.",
  },

  // Amara planned a big wedding and then had a small one, very high up.
  gown: {
    look: { skin: 5, hair: 'afro', hairColor: '#1a1210', accessory: 'earrings', facialHair: 'none', top: 'sweater', topColor: '#f08fa8', age: 'young' },
    bio: "Planned a wedding for two hundred, panicked beautifully, and eloped with the same person instead. The gown was fitted, steamed and never worn, and she's determined it will get its aisle.",
    tell: "Married on a weekday at the very top of a Ferris wheel. The ride operator signed as witness and cried.",
    secret: {
      cues: ['ferris wheel', 'big wheel', 'funfair', 'fairground'],
      reveal: "The Ferris wheel! We said our vows at the top and the operator held the ride so we could finish. Best queue I ever skipped.",
    },
    neighbors: ['couch', 'dj'],
    catch: "Yes! Oh, she's finally getting her day. Send me one photo. Just one.",
    walkLine: "That's okay! I hope your dress finds you. This one will wait.",
  },

  // Walt has a story for every campground and a score for every pie.
  teardrop: {
    look: { skin: 1, hair: 'short', hairColor: '#f0f0f0', accessory: 'hat', facialHair: 'mustache', top: 'collar', topColor: '#2f6b4f', age: 'older' },
    bio: "Has slept in campgrounds for forty years, the last few in the teardrop, and has a story for each. The knees have now voted for hotels, so the trailer needs someone with better cartilage.",
    tell: "Rates the pie at every roadside diner in a battered notebook. Top marks went to a cherry pie he never found again.",
    secret: {
      cues: ['pie', 'pies', 'cherry pie', 'pie notebook'],
      reveal: "The pie book! Forty years of diners, scored in forks. Best cherry pie of my life was at a gas station I never found again.",
    },
    neighbors: ['records', 'kayak', 'pinball'],
    catch: "Shake on it, partner. She pulls a little left. So do I.",
    walkLine: "No harm done. Sit a spell next time. I've got a story about Utah.",
  },

  // Ines shoots only film, and almost only puddles.
  ae1: {
    look: { skin: 2, hair: 'bob', hairColor: '#a8442a', accessory: 'hat', facialHair: 'none', top: 'overalls', topColor: '#5a7fb5', age: 'young' },
    bio: "Second-year art student who shoots only film and will explain why at length. She owns two of these cameras and has rent due, so the tidier one is going.",
    tell: "Photographs almost nothing but puddles. Says a good one is the sky having a second go.",
    secret: {
      cues: ['puddles', 'puddle', 'puddle photos'],
      reveal: "Puddles, yes! Everyone looks up for the sky. I think it's better with a bit of pavement in it. Sorry, did I explain metering yet?",
    },
    neighbors: ['strat', 'drone', 'lease'],
    catch: "Yes! Rule one: never open the back mid-roll. Rule two: see rule one.",
    walkLine: "No worries! The light's lovely right now anyway. I'll go shoot.",
  },

  // Devon is going back to the office and leaving the hot sauce at home.
  desk: {
    look: { skin: 4, hair: 'bald', hairColor: '#2b2b2b', accessory: 'glasses', facialHair: 'beard', top: 'collar', topColor: '#9cc3e6', age: 'adult' },
    bio: "Worked from the spare room for three years and is being called back to the office on Mondays. The desk was a hero. It is also the reason for two bruised shins, and has to go.",
    tell: "The fridge door is all homemade hot sauce, each bottle named for the neighbour it made cry.",
    secret: {
      cues: ['hot sauce', 'hot sauces', 'chillies', 'scotch bonnet'],
      reveal: "Ah, the hot sauce. The strongest batch is called The Gus, because he ate a spoonful, said 'fine', and left very quickly.",
    },
    neighbors: ['macbook', 'peloton', 'pinball'],
    catch: "Deal! Bring a friend to carry it. And a hex key. I've lost four.",
    walkLine: "No stress. I'll keep walking into it until you come back.",
  },

  // Farah is practical about everything, including winning.
  ebike: {
    look: { skin: 3, hair: 'long', hairColor: '#231815', accessory: 'scarf', facialHair: 'none', top: 'jacket', topColor: '#1b9960', age: 'adult' },
    bio: "Rode to work in every weather for two years with a flask and a plan. Now there's a parking space with her name on it, and she'd like the bike gone before she starts feeling guilty.",
    tell: "Captains the quiz team at the Anchor. They're called Quiz Pro Quo and nobody has beaten them since March.",
    secret: {
      cues: ['quiz', 'pub quiz', 'quiz pro quo', 'quiz night'],
      reveal: "Quiz Pro Quo, unbeaten since March. I do capitals and flags. Don't ask me about sport. That's Dana's round.",
    },
    neighbors: ['civic', 'roadbike'],
    catch: "Good. Fair for both of us. The charger's in the pannier.",
    walkLine: "All right. The offer's open until someone quicker turns up.",
  },

  // Mateo is in a hurry about everything except Sundays.
  switch: {
    look: { skin: 3, hair: 'afro', hairColor: '#20140e', accessory: 'cap', facialHair: 'none', top: 'tee', topColor: '#6a4fc4', age: 'young' },
    bio: "First-year student with a deadline, a new console in his basket and no patience for either. Kept the box and the screen protector, and would like you to hurry up and notice.",
    tell: "Rushes everything except his mum's empanadas, which take all of Sunday. The whole stairwell queues.",
    secret: {
      cues: ['empanadas', 'empanada', 'sunday cooking'],
      reveal: "Who told you? Yeah, Sundays I make my mum's empanadas. The whole building lines up on the stairs. It's the one thing I don't rush.",
    },
    neighbors: ['gamingpc', 'civic', 'lease'],
    catch: "Bet. Done. It's yours. Go easy on the left stick.",
    walkLine: "For real? Okay. Somebody else is messaging me as we speak.",
  },

  // Gus is gruff with people and helpless around one small green bird.
  pinball: {
    look: { skin: 0, hair: 'bald', hairColor: '#9a9a9a', accessory: 'none', facialHair: 'beard', top: 'tee', topColor: '#8c5a2b', age: 'older' },
    bio: "Keeps nine machines in a garage with better wiring than his house. Sells one a year to make room, and only to someone who can answer three questions about it without looking anything up.",
    tell: "A green budgie called Duchess rides on his shoulder and whistles the machine's theme, slightly flat.",
    secret: {
      cues: ['duchess', 'budgie', 'parakeet'],
      reveal: "Hmph. Duchess likes you, or she'd have bitten by now. She whistles that theme all day. Flat. I've stopped correcting her.",
    },
    neighbors: ['omega', 'teardrop', 'desk'],
    catch: "Fine. Sold. Level it properly or don't tell me about it.",
    walkLine: "Suit yourself. The machine isn't lonely. Neither am I.",
  },

  // Leila knows the sky by heart and bakes when it's hidden.
  telescope: {
    look: { skin: 4, hair: 'braids', hairColor: '#120e0c', accessory: 'earrings', facialHair: 'none', top: 'sweater', topColor: '#3a2f7a', age: 'adult' },
    bio: "Knows the night sky the way most people know their own kitchen. She's building a bigger telescope in the spare room, grinding the mirror by hand, and this one needs a new back garden.",
    tell: "Bakes cardamom buns while she waits for clouds to clear. A cloudy month is very good for the neighbours.",
    secret: {
      cues: ['cardamom', 'cardamom buns', 'buns'],
      reveal: "The cardamom buns! Clouds roll in, the oven goes on. One wet spring and half the street had to let out their waistbands.",
    },
    neighbors: ['drone', 'espresso', 'kayak'],
    catch: "Wonderful! Start with the moon. Then Saturn. Then call me.",
    walkLine: "That's fine! The sky's free in the meantime. Look up tonight.",
  },
};

/** The neighbour behind an item, or null. */
export function castFor(scenarioId) {
  return CAST[scenarioId] || null;
}

function cueRegex(cue) {
  const escaped = cue.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
  return new RegExp(`(^|[^a-z])${escaped}($|[^a-z])`, 'i');
}

/** The secret cues a message mentions for this item's neighbour (whole words only). */
export function secretCuesIn(text, scenarioId) {
  const c = castFor(scenarioId);
  if (!c) return [];
  const t = String(text || '');
  return c.secret.cues.filter((cue) => cueRegex(cue).test(t));
}
