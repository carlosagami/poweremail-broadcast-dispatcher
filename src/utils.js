function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function chunkError(err) {
  return {
    name: err?.name || "Error",
    message: err?.message || String(err),
    stack: err?.stack || "",
  };
}

module.exports = { sleep, chunkError };
