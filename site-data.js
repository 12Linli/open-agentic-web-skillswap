// SkillSwap Campus - site data (single source of truth for the agent's tools)
// All facts the assistant may state come from here, via site-actions.js tools.
window.SITE_DATA = {
  site_name: "SkillSwap Campus",
  tagline: "A student-run exchange for skills, gear and study spaces.",
  contact: { email: "hello@skillswap.example", desk: "Library ground floor, Desk 3" },
  policies: {
    borrowing: "Gear loans are free for enrolled students; max 3 active loans; return by 21:00 on the due date.",
    booking: "Study spaces can be booked up to 7 days ahead, max 2 hours per booking, one active booking per person.",
    tutoring: "Tutoring swaps are 1 credit per hour. New members start with 3 credits.",
    conduct: "No money changes hands on this site. Never share passwords or payment details with the assistant."
  },
  listings: [
    { id: "SK-101", kind: "tutoring", title: "Python & data analysis tutoring", provider: "Maya R.", credits_per_hour: 1, slots: ["Mon 14:00-16:00", "Wed 10:00-12:00"], tags: ["python", "pandas", "statistics"] },
    { id: "SK-102", kind: "tutoring", title: "Conversational Mandarin practice", provider: "Li Wei", credits_per_hour: 1, slots: ["Tue 18:00-19:00", "Thu 18:00-19:00"], tags: ["mandarin", "chinese", "language"] },
    { id: "SK-103", kind: "tutoring", title: "Guitar basics for beginners", provider: "Tom A.", credits_per_hour: 1, slots: ["Fri 16:00-17:30"], tags: ["guitar", "music"] },
    { id: "GE-201", kind: "gear", title: "Canon EOS R50 camera kit", provider: "Media Society", credits_per_hour: 0, slots: ["daily 09:00-21:00"], tags: ["camera", "photography", "video"] },
    { id: "GE-202", kind: "gear", title: "Projector + portable screen", provider: "Library Desk 3", credits_per_hour: 0, slots: ["daily 08:00-22:00"], tags: ["projector", "presentation"] },
    { id: "GE-203", kind: "gear", title: "Camping tent (4-person)", provider: "Outdoor Club", credits_per_hour: 0, slots: ["weekends"], tags: ["tent", "camping", "outdoor"] },
    { id: "SP-301", kind: "space", title: "Group study room B2 (seats 6, whiteboard)", provider: "Library", credits_per_hour: 0, slots: ["daily 08:00-22:00"], tags: ["study room", "group", "whiteboard"] },
    { id: "SP-302", kind: "space", title: "Quiet pod Q1 (seats 1, step-free access)", provider: "Library", credits_per_hour: 0, slots: ["daily 08:00-22:00"], tags: ["quiet", "pod", "accessible", "step-free"] },
    { id: "SP-303", kind: "space", title: "Maker corner bench (soldering, 3D printer)", provider: "Engineering Society", credits_per_hour: 0, slots: ["Mon-Fri 12:00-20:00"], tags: ["maker", "3d printing", "soldering"] }
  ]
};
