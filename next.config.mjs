export default {
  serverExternalPackages: ["@electric-sql/pglite"],
  // seed files are read at runtime, so ship them with the serverless functions
  outputFileTracingIncludes: { "/**": ["./data/*.json"] },
};
