export interface NotableArchive {
  domain: string;
  title: string;
  eraNote: string;
  earliestYear: number;
  compareA: string;
  compareB: string;
}

export const NOTABLE_ARCHIVES: NotableArchive[] = [
  {
    domain: "apple.com",
    title: "Apple Computer",
    eraNote: "From late-90s hardware catalogs to minimalist product showcases.",
    earliestYear: 1996,
    compareA: "1997",
    compareB: "2024",
  },
  {
    domain: "nasa.gov",
    title: "NASA",
    eraNote: "Shuttle mission logs, early Earth imagery, and Artemis dispatches.",
    earliestYear: 1996,
    compareA: "1997",
    compareB: "2024",
  },
  {
    domain: "wikipedia.org",
    title: "Wikipedia",
    eraNote: "The multilingual encyclopedia portal from its first decade onward.",
    earliestYear: 2001,
    compareA: "2002",
    compareB: "2024",
  },
  {
    domain: "archive.org",
    title: "Internet Archive",
    eraNote: "The Wayback Machine's own homepage evolving over nearly thirty years.",
    earliestYear: 1996,
    compareA: "1999",
    compareB: "2024",
  },
  {
    domain: "nytimes.com",
    title: "The New York Times",
    eraNote: "Early web broadsheet columns through modern digital editions.",
    earliestYear: 1996,
    compareA: "1998",
    compareB: "2024",
  },
  {
    domain: "bbc.co.uk",
    title: "BBC Online",
    eraNote: "Public broadcast portals from dial-up navigation to responsive grids.",
    earliestYear: 1996,
    compareA: "1999",
    compareB: "2024",
  },
  {
    domain: "cern.ch",
    title: "CERN",
    eraNote: "Birthplace of the World Wide Web, captured across decades of research.",
    earliestYear: 1996,
    compareA: "1998",
    compareB: "2024",
  },
  {
    domain: "mit.edu",
    title: "MIT",
    eraNote: "University homepages and academic publishing across web eras.",
    earliestYear: 1996,
    compareA: "1997",
    compareB: "2024",
  },
];

export const CURATED_COMPARISONS = [
  {
    domain: "apple.com",
    label: "Apple · 1997 vs 2024",
    detail: "Performa tables to edge-to-edge typography",
    a: "1997",
    b: "2024",
  },
  {
    domain: "nasa.gov",
    label: "NASA · 1998 vs 2024",
    detail: "Mars Pathfinder era to modern mission portals",
    a: "1998",
    b: "2024",
  },
  {
    domain: "wikipedia.org",
    label: "Wikipedia · 2002 vs 2024",
    detail: "Early wiki front page to global language index",
    a: "2002",
    b: "2024",
  },
  {
    domain: "cern.ch",
    label: "CERN · 1998 vs 2024",
    detail: "Classic academic directories to modern research news",
    a: "1998",
    b: "2024",
  },
];
