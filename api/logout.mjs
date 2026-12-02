import { clearCookie, json } from './_lib.mjs';
export default function handler(req, res) { res.setHeader('set-cookie', clearCookie()); json(res, 200, { ok: true }); }
