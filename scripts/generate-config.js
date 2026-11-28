const fs = require("fs");
const path = require("path");

const config = {
  apiKey: process.env.FIREBASE_API_KEY || "",
  authDomain: process.env.FIREBASE_AUTH_DOMAIN || "",
  databaseURL: process.env.FIREBASE_DATABASE_URL || "",
  projectId: process.env.FIREBASE_PROJECT_ID || "",
  storageBucket: process.env.FIREBASE_STORAGE_BUCKET || "",
  messagingSenderId: process.env.FIREBASE_MESSAGING_SENDER_ID || "",
  appId: process.env.FIREBASE_APP_ID || ""
};

const configDir = path.join(__dirname, "..", "config");
const configPath = path.join(configDir, "firebase-config.js");

fs.mkdirSync(configDir, { recursive: true });
fs.writeFileSync(
  configPath,
  `export const firebaseConfig = ${JSON.stringify(config, null, 2)};\n`,
  "utf8"
);

console.log("config/firebase-config.js gerado com sucesso.");