const drawings: Record<string, string> = {
  Food: "M5 34L11 7Q24 9 33 22L5 34ZM10 12Q22 15 28 25M14 20a2 2 0 1 0 4 1a2 2 0 1 0-4-1M13 27l1-1M22 21l1 2",
  Etiquette:
    "M16 26Q3 27 4 15T22 5Q37 6 35 18T24 26L14 34ZM12 15l1 1M20 15l1 1M27 15l1 1",
  Relationships: "M19 34Q-4 15 7 7Q15 1 20 13Q27 0 34 9Q41 18 19 34Z",
  Work: "M6 12L8 27Q17 32 26 27L28 12ZM28 14Q39 10 35 19Q33 23 27 22M4 32Q18 35 31 32M14 8Q18 6 15 2M21 8Q25 6 22 2",
  Lifestyle:
    "M9 6Q4 9 5 20Q7 36 24 33Q33 30 35 21Q12 31 14 4ZM27 3L29 10L35 12L29 14L27 20L25 14L20 12L25 10Z",
  Daily: "M20 3L24 15L37 15L27 23L30 36L20 28L8 35L13 22L3 14L16 15Z",
  Profile:
    "M7 6L32 4L34 33L9 36ZM13 6L15 35M5 12H10M5 19H10M6 26H11M20 14L27 13M20 19L26 18",
  Community:
    "M4 22L6 10Q30 3 31 15Q33 26 17 24L8 32L10 24ZM25 26L34 33L33 26Q39 24 36 17",
  Explore: "M19 30C0 29 3 4 18 5S35 27 19 30ZM27 26L36 35M10 16Q11 10 17 10",
  sun: "M20 29C8 30 8 11 19 11S33 28 20 29ZM20 2V6M20 34V38M2 20H6M34 20H38M7 7L10 10M30 30L33 33M7 33L10 30M30 10L33 7",
};
export function Sketch({ name }: { name: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 40 40"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinejoin="round"
      strokeLinecap="round"
    >
      <path d={drawings[name]} />
    </svg>
  );
}
export function Mascot({ cat = false }: { cat?: boolean }) {
  return (
    <img
      alt=""
      title={cat ? "Moss, unconvinced" : "Pip, absolutely delighted"}
      className={cat ? "cat" : "sprout"}
      src={cat ? "/assets/moss.svg" : "/assets/pip.svg"}
    />
  );
}
export function Pair() {
  return (
    <div className="pair">
      <Mascot />
      <span>♡</span>
      <Mascot cat />
    </div>
  );
}
const friends = [
  {
    name: "Clover",
    colour: "#cfb9e7",
    ears: "M45 55C5 -3 41 -16 66 45M95 44C108 -14 151 2 117 58",
    face: "M54 74v5M106 74v5M73 83q4 8 7 0q4 8 8 0",
    extra: (
      <path d="M48 42L34 20M109 42L119 21" stroke="#f9d0da" strokeWidth="8" />
    ),
  },
  {
    name: "Toast",
    colour: "#edb882",
    ears: "M34 64C-9 36 40 3 58 46M104 45C130 2 168 43 126 65",
    face: "M50 74l14 4M110 74l-14 4M76 85l4 3 4-3zM80 88v4",
    extra: (
      <ellipse cx="80" cy="87" rx="15" ry="11" fill="#ffdbab" stroke="none" />
    ),
  },
  {
    name: "Sunny",
    colour: "#ffe092",
    ears: "M69 43Q44 12 77 30Q83 1 90 41",
    face: "M49 76q4-10 10 0M101 76q6-10 11 0",
    extra: <path fill="#ef9854" d="M59 85Q79 69 100 85Q84 106 59 85Z" />,
  },
  {
    name: "Boo",
    colour: "#b6dce5",
    ears: "M38 63Q24 33 60 38Q84 8 103 46",
    face: "M51 68v9M107 68v9M75 86a5 7 0 1 0 10 0a5 7 0 1 0-10 0",
    extra: (
      <path
        fill="#ffdc83"
        d="M110 39l3 9 11 1-8 7 2 10-9-6-9 4 3-10-7-7 10 1Z"
      />
    ),
  },
];
export function Player({ index }: { index: number }) {
  if (index < 2) return <Mascot cat={index === 1} />;
  const f = friends[index - 2];
  return (
    <svg
      className="guest"
      viewBox="0 0 160 130"
      aria-hidden="true"
      fill={f.colour}
      stroke="#392637"
      strokeWidth="3.6"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <title>{f.name}</title>
      <path d={f.ears} />
      <path d="M26 104C14 61 40 35 82 36S145 66 132 108Q80 127 26 104Z" />
      <path
        stroke="#fff"
        opacity=".48"
        strokeWidth="5"
        d="M39 62Q44 51 59 49"
      />
      {f.extra}
      <path d={f.face} fill="#392637" strokeWidth="4" />
      <path stroke="#de8990" d="M40 86l3-4m4 4 3-4m60 4 3-4m4 4 3-4" />
      <path d="M29 110C26 92 60 93 57 113C55 129 30 127 29 110ZM102 111C102 94 131 94 131 112C129 130 102 126 102 111Z" />
    </svg>
  );
}
