import { E, json } from './_lib.mjs';
// Public by design: the Firebase web config is not a secret.
export default function handler(req, res) {
  json(res, 200, {
    firebase: { apiKey: E('FIREBASE_API_KEY'), authDomain: E('FIREBASE_AUTH_DOMAIN'), projectId: E('FIREBASE_PROJECT_ID'), appId: E('FIREBASE_APP_ID') },
    password: E('ENABLE_PASSWORD_LOGIN') !== '0',
  });
}
