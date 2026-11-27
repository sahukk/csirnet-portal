// csirnet.ankurx.in settings.
// Leave both values empty for PREVIEW MODE (sample data, nothing saved).
// After the Supabase project is made, paste its Project URL and the "publishable" key here.
// Both are safe to be public: the access rules in supabase/schema.sql protect the data.
window.PORTAL_CONFIG = {
  SUPABASE_URL: "https://dbyrvqidgxczdvcuxtrx.supabase.co",
  SUPABASE_ANON_KEY: "sb_publishable_dNDGWLg0bRm2wdV4JXGJjg_cJPja3Xw",
  COURSE_NAME: "CSIR NET Life Sciences & Biotechnology — Botany Track",
  STORAGE_LIMIT_MB: 1024, // Supabase free plan file storage
  // Payments by UPI. Leave UPI_ID empty to show "opens soon".
  PAYMENT: {
    UPI_ID: "",          // kept EMPTY here: the real UPI ID is in the private database (table app_settings, key "upi")
    PAYEE_NAME: "",
    PLANS: [             // tier = the level this payment opens
      { name: "Seat reservation — January 2027 batch", amount: 25, tier: "reserved", note: "adjusted in the course fee" },
      // { name: "Full course (Founding Member price)", amount: 1600, tier: "full" },   // from January
    ],
  },
  RESERVE_TERMS: "The ₹25 is adjusted in the course fee. If admission does not open by 31 March 2027, it is refunded.",
  FOUNDING_TEXT: "Admission opens in January 2027. As a Founding Member you will get the course at 60% off. We will email you.",
  // What each level gives (shown to visitors and members).
  LEVELS_TEXT: {
    public: ["Course plan and syllabus", "1 sample class handout", "Official CSIR NET papers"],
    free: ["Everything for visitors", "More class handouts", "Practice questions (daily limit)", "Ask a few doubts each month"],
    reserved: ["Everything for free members", "Even more handouts", "More practice and doubts", "Founding Member price: 60% off"],
    full: ["All " + "93 class handouts", "Full PYQ workbook and tests", "Unlimited practice", "Teacher sessions when held"],
  },
};
