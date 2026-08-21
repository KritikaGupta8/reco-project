// Minimal JSON-file persistence. Good enough for a hackathon/demo backend —
// swap for Postgres/Mongo in production without touching the routes, since
// they only ever call get()/set() below.

const fs = require("fs");
const path = require("path");

const DB_PATH = path.join(__dirname, "..", "data", "store.json");

function readAll() {
  if (!fs.existsSync(DB_PATH)) return {};
  try {
    return JSON.parse(fs.readFileSync(DB_PATH, "utf8"));
  } catch {
    return {};
  }
}

function writeAll(obj) {
  fs.writeFileSync(DB_PATH, JSON.stringify(obj, null, 2));
}

function get(key) {
  const all = readAll();
  return all[key];
}

function set(key, value) {
  const all = readAll();
  all[key] = value;
  writeAll(all);
  return value;
}

module.exports = { get, set };
