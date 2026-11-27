// csirnet.ankurx.in settings.
// Leave both values empty for PREVIEW MODE (sample data, nothing saved).
// After the Supabase project is made, paste its Project URL and the "publishable" key here.
// Both are safe to be public: the access rules in supabase/schema.sql protect the data.
window.PORTAL_CONFIG = {
  SUPABASE_URL: "https://dbyrvqidgxczdvcuxtrx.supabase.co",
  SUPABASE_ANON_KEY: "sb_publishable_dNDGWLg0bRm2wdV4JXGJjg_cJPja3Xw",
  COURSE_NAME: "CSIR NET Life Sciences & Biotechnology — Botany Track",
  STORAGE_LIMIT_MB: 1024, // Supabase free plan file storage
  // Course fee by UPI. Leave UPI_ID empty to show "payment opens soon".
  PAYMENT: {
    UPI_ID: "",          // e.g. "name@okhdfcbank" (the ID students pay to)
    PAYEE_NAME: "",      // name the UPI app should show, e.g. "Krishna Kumar Sahu"
    PLANS: [             // what students can pay for
      { name: "Full course", amount: 0, note: "" },
    ],
  },
};
