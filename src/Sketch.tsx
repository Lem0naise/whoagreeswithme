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
