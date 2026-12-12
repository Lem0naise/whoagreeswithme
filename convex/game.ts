export const DAY = 86400000;
export const LAUNCH_DAY = 20799; // 2026-12-12 UTC (Day #1)
export const dayNumber = (day: number) => Math.max(1, day - LAUNCH_DAY + 1);
export type GuessTier = "hit" | "close" | "miss" | "none";
export function guessTier(score: number | null): GuessTier {
  if (score === null) return "none";
  if (score >= 90) return "hit";
  if (score >= 75) return "close";
  return "miss";
}
export function guessEmoji(score: number | null): string {
  const tier = guessTier(score);
  return tier === "hit"
    ? "🟩"
    : tier === "close"
      ? "🟨"
      : tier === "miss"
        ? "⬛"
        : "⬜";
}
export function scoreRank(avgScore: number): string {
  if (avgScore >= 90) return "telepathic";
  if (avgScore >= 75) return "reads the room";
  if (avgScore >= 55) return "mostly tuned in";
  if (avgScore >= 35) return "mildly out of touch";
  return "from another planet";
}
const bank = [
  `Cold pizza tastes better than reheated pizza.
Pineapple belongs on pizza.
Ketchup belongs in the fridge.
Chips are better with mayonnaise.
Breakfast food tastes better at night.
A hot dog is a sandwich.
A burger is better without cheese.
Sharing plates ruin dinner.
Tea tastes better without milk.
The crust is the best part of a pizza.
Chocolate belongs in the fridge.
Soup is a drink.
Leftovers are the best part of a roast.
Fruit belongs in a salad.
A brownie edge beats a brownie centre.
Brunch is overrated.
Cereal counts as dinner.
Cake is better without icing.
Coffee tastes better iced.
Thin fries beat chunky chips.
A meal needs something sweet at the end.
Mushrooms improve a full English.
Salted popcorn beats sweet popcorn.
The best part of a holiday is the food.
Toast should be almost burnt.
Water tastes better from a glass.
Milk goes in before the tea.
A picnic beats a restaurant.`,
  `Guests should always take off their shoes.
Reclining your seat on a plane is fair game.
Voice notes over two minutes are rude.
Calling without texting first is rude.
Everyone should stand up for a standing ovation.
Splitting the bill equally is usually fairest.
A thumbs-up is a perfectly polite reply.
Being five minutes late counts as on time.
You should always ask before posting a group photo.
It is fine to bring your own snacks to the cinema.
You should give up your train seat for a tired stranger.
The middle seat gets both armrests.
Putting a bag on an empty train seat is fine.
You should warn people before dropping by.
Leaving a party without saying goodbye is fine.
It is rude to read over someone’s shoulder.
An empty gym is a perfectly good place to film yourself.
It is okay to ask what someone earns.
Shopping trolleys should always go back to the bay.
It is fine to wear headphones at the dinner table.
The person who cooks should never wash up.
Pets belong in cafés.
You should tip even when service is average.
It is okay to correct a stranger’s pronunciation.
You should be able to reserve a sunbed with a towel.
You should text when you get home after a night out.
People should wait for everyone’s food before eating.
A handwritten thank-you beats a text.`,
  `Friends can go months without talking and still be close.
It is fine to use AI to write a dating bio.
Couples should share their phone passcodes.
A first date should last less than an hour.
You can stay friends with an ex.
A long friendship deserves a second chance.
Couples should have separate bank accounts.
It is fine to go on holiday without your partner.
A surprise party is a great birthday gift.
Friends should tell you if they dislike your partner.
You should ask before bringing a plus-one.
A pet is a dealbreaker on a first date.
It is fine to cancel plans because you feel tired.
A walk beats dinner for a first date.
Your best friend should get a spare key.
Shared hobbies matter more than shared music taste.
A good friend tells you when your haircut looks bad.
You should always remember a close friend’s birthday.
It is fine to mute the family group chat.
Couples should have separate duvets.
A homemade gift beats an expensive one.
Friends should pay each other back even for tiny amounts.
Your partner should be your best friend.
Watching ahead in a shared series is a betrayal.
It is fine to ask for cash as a wedding gift.
You should meet someone’s friends before dating seriously.
Family group chats need quiet hours.
Moving in together should come before marriage.`,
  `A four-day week would make me more productive.
Cameras should be optional on video calls.
Work friends count as real friends.
Meetings should default to 15 minutes.
Salary ranges should be public.
Working from home beats a pay rise.
Team building should happen during work hours.
A long commute is worth it for a dream job.
School should start later in the morning.
Group projects deserve individual grades.
An open-plan office makes it harder to think.
Lunch breaks should be paid.
A good manager beats a bigger salary.
You should never check work messages on holiday.
Every office needs a quiet room.
A dress code helps people focus.
The best ideas happen away from a desk.
Being early to a meeting is a waste of time.
You should be able to nap at work.
Homework should be optional.
A degree is worth the cost.
Music helps me concentrate.
Job interviews should include questions in advance.
Office birthdays are awkward.
A standing desk is worth the money.
You should leave work on time even when your team stays late.
School uniforms make life easier.
I would take less money to do more interesting work.`,
  `Rain makes a weekend better.
A book is better than its film adaptation.
I would rather travel alone than in a big group.
Sleeping in beats an early start.
A holiday needs a detailed plan.
Subtitles make every film better.
Birthdays are overrated.
A year without social media would make me happier.
Concerts are better without phones.
A dog belongs on the sofa.
One big holiday beats lots of weekends away.
A bath beats a shower.
It is worth paying extra for a window seat.
I would live by the sea even if it meant a smaller home.
A night in beats a night out.
Rewatching a favourite film beats trying a new one.
Summer is the worst season.
I would give up music before giving up films.
I prefer a paper map to directions on my phone.
An alarm should never have a snooze button.
A messy room helps creativity.
Going to the cinema alone is underrated.
I would trade a garden for a bigger kitchen.
A city break beats a beach holiday.
I enjoy making plans more than following them.
The best way to explore a city is to get lost.
An annual birthday trip beats a party.
I would rather be too cold than too hot.`,
].map((s) => s.split("\n"));
// Only the middle slots rotate into pick-one questions. The association
// calculation always compares the two outside agree/disagree statements.
const picks = [
  [
    ["An unexpected phone call. What do you do?", "Pick up", "Text back"],
    ["Splitting a dinner bill?", "Even split", "Pay my share"],
    ["The party’s winding down. How do you leave?", "Say goodbye", "Slip out"],
    ["Who gets the last slice?", "The host", "A guest"],
    ["You’re running five minutes late.", "Send a text", "Just show up"],
    ["Which is worse at the cinema?", "Talking", "Bright screens"],
    ["Someone cuts the queue. What’s your move?", "Speak up", "Silent glare"],
    ["A friend has food in their teeth.", "Tell them", "Mime it"],
    ["Your train seat is taken.", "Ask for it", "Sit elsewhere"],
    ["Thanking someone for a gift?", "Write a card", "Send a text"],
    ["A neighbour drops by unannounced.", "Kettle on", "Lights off"],
    ["One free armrest. Who gets it?", "First dibs", "Take turns"],
    ["Dinner guests arrive early. How do you feel?", "Delighted", "Panicked"],
    [
      "A friend sends a five-minute voice note.",
      "Normal speed",
      "Double speed",
    ],
  ],
  [
    ["Your ideal first date?", "Dinner", "A walk"],
    ["Which gift would you rather get?", "A surprise", "My wishlist"],
    ["How do you catch up with an old friend?", "Long call", "Meet for tea"],
    ["Which would you rather share?", "A wardrobe", "A playlist"],
    ["Someone’s upset. What do you offer first?", "Advice", "A hug"],
    ["What matters more in a partner?", "Shared tastes", "Shared humour"],
    ["One bed. How many duvets?", "One", "Two"],
    ["Plans fall through. First reaction?", "Relief", "Disappointment"],
    ["A friend gets a terrible haircut.", "Be honest", "Be kind"],
    ["Your ideal birthday?", "Big party", "Few friends"],
    ["Who plans the holiday?", "Me", "Someone else"],
    ["Your friend spoils the ending.", "Forgive", "Hold a grudge"],
    ["Who gets to pick the film?", "Take turns", "Put it to a vote"],
    ["A weekend away with friends. Where to?", "Cabin", "City"],
  ],
  [
    ["Which work perk would you pick?", "More pay", "More leave"],
    ["When do you do your best thinking?", "Early morning", "Late at night"],
    ["A meeting gets cancelled. What’s first?", "Coffee", "Inbox"],
    ["Which desk would you choose?", "Window seat", "Quiet corner"],
    ["Big project due. How do you tackle it?", "Start early", "Last minute"],
    ["How do you take notes?", "Pen & paper", "Keyboard"],
    ["Your ideal lunch break?", "Solo walk", "Team lunch"],
    ["How do you focus?", "Music", "Silence"],
    ["Which would you rather give up?", "Meetings", "Email"],
    ["Where do you work best?", "At home", "In the office"],
    ["You get a four-day week. Pick your day off.", "Monday", "Friday"],
    ["Which skill would you rather master?", "Presenting", "Writing"],
    ["How would you rather get feedback?", "In person", "In writing"],
    ["Pick a commute.", "Walk in rain", "Packed train"],
  ],
];

export const DAILY_COUNT = 3;
export function prompts(day: number) {
  const step = (i: number) =>
    bank[i][
      (((day * [1, 3, 5, 9, 11][i] + i * 7 + Math.floor(day / 28) * 2 * i) %
        28) +
        28) %
        28
    ];
  const g = ((day % 3) + 3) % 3;
  const pickTopic = g + 1;
  const [question, left, right] = picks[g][((day % 14) + 14) % 14];
  const pickItem = {
    text: question,
    options: { left, right },
  };
  if (day % 28 === 0) {
    return [{ text: bank[0][0] }, pickItem, { text: bank[0][1] }];
  }
  const rest = [0, 1, 2, 3, 4].filter((t) => t !== pickTopic);
  const t0 = rest[((day % 4) + 4) % 4];
  const t2 = rest[(((day + 2) % 4) + 4) % 4];
  return [{ text: step(t0) }, pickItem, { text: step(t2) }];
}
const bit = (mask: number, i: number) => Boolean(mask & (1 << i));
export const verdict = (yes: number, total: number) =>
  !total
    ? "No votes"
    : yes * 2 === total
      ? "Tie"
      : yes * 2 > total
        ? "Agree"
        : "Disagree";
export function insight(bins: number[]) {
  // Prespecified pair (first and last statement), two-sided conservative 99% interval for a difference in proportions.
  if (bins.length < 4) return null;
  const last = Math.round(Math.log2(bins.length)) - 1;
  let a = 0,
    b = 0,
    x = 0,
    y = 0;
  bins.forEach((n, m) => {
    if (bit(m, 0)) {
      a += n;
      if (bit(m, last)) x += n;
    } else {
      b += n;
      if (bit(m, last)) y += n;
    }
  });
  if (Math.min(x, y, a - x, b - y) < 10 || Math.min(a, b) < 50) return null;
  const p = x / a,
    q = y / b,
    d = p - q,
    margin = 2.58 * Math.sqrt((p * (1 - p)) / a + (q * (1 - q)) / b);
  return Math.abs(d) > margin
    ? {
        difference: Math.round(d * 100),
        margin: Math.ceil(margin * 100),
        a,
        b,
        x,
        y,
      }
    : null;
}
