require('dotenv').config();
const express = require('express');
const cors = require('cors');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const cron = require('node-cron');
const fs = require('fs');
const path = require('path');
const ffmpeg = require('fluent-ffmpeg');
const { GoogleGenerativeAI } = require('@google/generative-ai');

const app = express();
const allowedOrigins = (process.env.FRONTEND_URL || '*').split(',').map(s => s.trim());

app.use(cors({
  origin: (origin, callback) => {
    if (!origin || allowedOrigins.includes('*') || allowedOrigins.includes(origin)) {
      return callback(null, true);
    }
    return callback(null, true);
  },
  credentials: true
}));
app.use(express.json({ limit: '5mb' }));

const PORT = process.env.PORT || 3000;
const JWT_SECRET = process.env.JWT_SECRET || 'ai_office_secret_key_change_me';
const GEMINI_API_KEY = process.env.GEMINI_API_KEY || '';
const MODEL_NAME = 'gemini-3.5-flash-lite';

// Simple persistent JSON DB (Use MongoDB/PostgreSQL for large scale production)
const DB_FILE = path.join(__dirname, 'db.json');
function loadDB() {
  if (!fs.existsSync(DB_FILE)) {
    const initial = { users: [], memory: [], accounts: [], schedules: [], analytics: [] };
    fs.writeFileSync(DB_FILE, JSON.stringify(initial, null, 2));
    return initial;
  }
  return JSON.parse(fs.readFileSync(DB_FILE, 'utf-8'));
}
function saveDB(data) {
  fs.writeFileSync(DB_FILE, JSON.stringify(data, null, 2));
}

function authMiddleware(req, res, next) {
  const token = req.headers.authorization?.split(' ')[1];
  if (!token) return res.status(401).json({ error: 'Login required bhai!' });
  try {
    req.user = jwt.verify(token, JWT_SECRET);
    next();
  } catch (err) {
    res.status(401).json({ error: 'Session expire ho gaya, dubara login karein.' });
  }
}

app.get('/', (req, res) => {
  res.json({
    status: 'OK',
    service: 'AI-Office 7-Agent Backend is running!',
    model: MODEL_NAME,
    time: new Date().toISOString()
  });
});

// --- AUTH ---
app.post('/api/auth/signup', async (req, res) => {
  try {
    const { name, email, password } = req.body;
    if (!name || !email || !password) return res.status(400).json({ error: 'Sab fields bharna zaroori hai' });

    const db = loadDB();
    if (db.users.find(u => u.email.toLowerCase() === email.toLowerCase())) {
      return res.status(400).json({ error: 'Ye email pehle se registered hai' });
    }

    const hashedPassword = await bcrypt.hash(password, 10);
    const newUser = {
      id: Date.now().toString(),
      name: name.trim(),
      email: email.trim().toLowerCase(),
      password: hashedPassword,
      createdAt: new Date().toISOString()
    };
    db.users.push(newUser);
    saveDB(db);

    const token = jwt.sign({ id: newUser.id, name: newUser.name, email: newUser.email }, JWT_SECRET, { expiresIn: '14d' });
    res.json({ token, user: { id: newUser.id, name: newUser.name, email: newUser.email } });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/auth/login', async (req, res) => {
  try {
    const { email, password } = req.body;
    const db = loadDB();
    const user = db.users.find(u => u.email.toLowerCase() === (email || '').trim().toLowerCase());
    if (!user) return res.status(400).json({ error: 'Ye email registered nahi hai' });

    const match = await bcrypt.compare(password, user.password);
    if (!match) return res.status(400).json({ error: 'Galat password hai bhai' });

    const token = jwt.sign({ id: user.id, name: user.name, email: user.email }, JWT_SECRET, { expiresIn: '14d' });
    res.json({ token, user: { id: user.id, name: user.name, email: user.email } });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// --- USER DATA ---
app.get('/api/data', authMiddleware, (req, res) => {
  const db = loadDB();
  res.json({
    memory: db.memory.filter(m => m.userId === req.user.id),
    accounts: db.accounts.filter(a => a.userId === req.user.id),
    schedules: db.schedules.filter(s => s.userId === req.user.id)
  });
});

app.post('/api/memory', authMiddleware, (req, res) => {
  const { text } = req.body;
  if (!text) return res.status(400).json({ error: 'Memory text khali nahi ho sakta' });
  const db = loadDB();
  const item = { id: Date.now().toString(), userId: req.user.id, text, date: new Date().toISOString() };
  db.memory.push(item);
  saveDB(db);
  res.json(item);
});

app.delete('/api/memory/:id', authMiddleware, (req, res) => {
  const db = loadDB();
  db.memory = db.memory.filter(m => !(m.id === req.params.id && m.userId === req.user.id));
  saveDB(db);
  res.json({ ok: true });
});

app.post('/api/accounts', authMiddleware, (req, res) => {
  const { platform, name, channelId } = req.body;
  if (!platform || !name) return res.status(400).json({ error: 'Platform aur account name zaroori hai' });
  const db = loadDB();
  const acc = {
    id: Date.now().toString(),
    userId: req.user.id,
    platform,
    name,
    channelId: channelId || '',
    status: 'Connected (Ready for OAuth Token)',
    connectedAt: new Date().toISOString()
  };
  db.accounts.push(acc);
  saveDB(db);
  res.json(acc);
});

app.delete('/api/accounts/:id', authMiddleware, (req, res) => {
  const db = loadDB();
  db.accounts = db.accounts.filter(a => !(a.id === req.params.id && a.userId === req.user.id));
  saveDB(db);
  res.json({ ok: true });
});

app.post('/api/schedules', authMiddleware, (req, res) => {
  const { title, time, platform } = req.body;
  const db = loadDB();
  const sched = {
    id: Date.now().toString(),
    userId: req.user.id,
    title: title || 'Daily Video Post',
    time: time || '09:00',
    platform: platform || 'All (YT + FB + IG)',
    createdAt: new Date().toISOString()
  };
  db.schedules.push(sched);
  saveDB(db);
  res.json(sched);
});

// --- 7-AGENT GEMINI MEETING ---
app.post('/api/meeting', authMiddleware, async (req, res) => {
  const { topic, language, apiKeyOverride } = req.body;
  const db = loadDB();
  const memories = db.memory.filter(m => m.userId === req.user.id).map(m => m.text).join('; ');
  const activeKey = apiKeyOverride || GEMINI_API_KEY;

  if (!activeKey) {
    return res.json({
      source: 'fallback',
      dialogue: [
        { agent: 'Aarav Sharma', role: 'Manager', text: `Team, aaj ka topic hai "${topic || 'Next Viral Video'}". Sab apna quick update do.` },
        { agent: 'Ananya Verma', role: 'PA', text: `Good morning jaan! Maine sabhi agents ki report ready kar li hai, bas aap smile kijiye aur dekhiye aaj hum kitna grow karte hain.` },
        { agent: 'Rohan Mehta', role: 'Script Writer', text: `16:9 long script ready hai aur usi se 55 second ka high-hook 9:16 Short script bhi nikal liya hai.` },
        { agent: 'Priya Patel', role: 'Video Producer', text: `FFmpeg crop pipeline set hai. 16:9 se vertical 1080x1920 Reel crisp quality mein export hogi.` },
        { agent: 'Kabir Singh', role: 'Thumbnail Designer', text: `High-contrast thumbnail concept ready hai, CTR 8% se upar jaane ka target hai.` },
        { agent: 'Sneha Iyer', role: 'SEO & Analytics', text: `Trending tags, Hindi-English title hook aur hashtags lock kar diye hain.` },
        { agent: 'Vikram Joshi', role: 'Auto-Post Manager', text: `YouTube, Facebook aur Instagram par schedule set hai. Time aate hi auto-post ho jayega.` }
      ]
    });
  }

  try {
    const client = new GoogleGenerativeAI(activeKey);
    const model = client.getGenerativeModel({ model: MODEL_NAME });
    const prompt = `
You are simulating a live, realistic Indian AI-Office video conferencing meeting with 7 agents.
Agents:
1. Aarav Sharma (Manager - professional leader)
2. Ananya Verma (Personal Assistant - sweet, warm, caring, emotionally attached like a loving girlfriend & loyal Indian PA, reports nicely to boss ${req.user.name})
3. Rohan Mehta (Script Writer - writes 16:9 long video and extracts 9:16 short reel)
4. Priya Patel (Video Producer - handles 16:9 to 9:16 video conversion & editing)
5. Kabir Singh (Thumbnail Designer - designs high CTR thumbnails)
6. Sneha Iyer (SEO & Analytics - analyzes past video views, subs, tags)
7. Vikram Joshi (Auto-Post Manager - schedules & auto-posts to YouTube, Facebook, Instagram)

Language: ${language || 'Hinglish'}
Boss Name: ${req.user.name}
Boss Instructions/Memory: ${memories || 'Focus on fast subscriber growth and viral shorts'}
Topic: ${topic || 'Next viral YouTube 16:9 video and 9:16 short plan'}

Return ONLY a valid JSON array of exactly 7 objects (no markdown fences):
[{"agent":"Aarav Sharma","role":"Manager","text":"..."}]
`;
    const result = await model.generateContent(prompt);
    const text = result.response.text().replace(/```json|```/g, '').trim();
    const jsonMatch = text.match(/\[[\s\S]*\]/);
    const dialogue = JSON.parse(jsonMatch ? jsonMatch[0] : text);
    res.json({ source: 'gemini', model: MODEL_NAME, dialogue });
  } catch (err) {
    res.status(500).json({ error: 'Gemini API error: ' + err.message });
  }
});

// --- 16:9 TO 9:16 STUDIO ---
app.post('/api/studio', authMiddleware, async (req, res) => {
  const { topic, language, apiKeyOverride } = req.body;
  const activeKey = apiKeyOverride || GEMINI_API_KEY;
  if (!activeKey) {
    return res.json({
      longScript: `[16:9 Long Video Script for: ${topic}]\n0:00 Hook: Kya aap jaante hain ${topic} se aap 10x fast grow kar sakte hain?\n0:30 Main Value: Step 1, Step 2, Step 3 detailed explanation.\n4:00 Call to Action: Subscribe & share karein!`,
      shortScript: `[9:16 Short/Reel Script - Auto Cut]\n0:00 Fast Hook: Stop scrolling! ${topic} ka sabse bada secret...\n0:45 Ending: Full video YouTube channel par dekhein!`,
      thumbnail: `Bold yellow text "${topic}", shocked expressive face, dark blue-purple gradient background, high contrast.`,
      seoTags: `${topic}, viral video, youtube growth, hindi tutorial, shorts, reels`
    });
  }
  try {
    const client = new GoogleGenerativeAI(activeKey);
    const model = client.getGenerativeModel({ model: MODEL_NAME });
    const prompt = `Create a content pack in ${language || 'Hinglish'} for topic: "${topic}".
Return ONLY valid JSON:
{"longScript":"...","shortScript":"...","thumbnail":"...","seoTags":"..."}`;
    const result = await model.generateContent(prompt);
    const text = result.response.text().replace(/```json|```/g, '').trim();
    const jsonMatch = text.match(/\{[\s\S]*\}/);
    res.json(JSON.parse(jsonMatch ? jsonMatch[0] : text));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// --- FFMPEG 16:9 -> 9:16 CONVERTER ---
app.post('/api/convert-short', authMiddleware, (req, res) => {
  const { inputPath, outputPath } = req.body;
  if (!inputPath || !fs.existsSync(inputPath)) {
    return res.status(400).json({ error: 'Valid input video path server par nahi mila' });
  }
  const out = outputPath || path.join(__dirname, `short_${Date.now()}.mp4`);
  ffmpeg(inputPath)
    .videoFilters('crop=ih*9/16:ih,scale=1080:1920')
    .duration(58)
    .on('end', () => res.json({ message: '9:16 Short ready!', outputPath: out }))
    .on('error', err => res.status(500).json({ error: err.message }))
    .save(out);
});

// --- DAILY AUTO-SCHEDULE CRON ---
cron.schedule('0 9 * * *', () => {
  console.log('[AI-Office Cron] Daily 9 AM auto-script & schedule check running...');
});
const { MsEdgeTTS, OUTPUT_FORMAT } = require('msedge-tts');

// Har agent ki apni alag, 100% clean Indian Hindi/English neural voice (no gender mix!)
const AGENT_VOICES = {
  'Aarav Sharma':   { voice: 'hi-IN-MadhurNeural',   rate: '-3%', pitch: '-2Hz' },
  'Ananya Verma':   { voice: 'hi-IN-SwaraNeural',    rate: '-4%', pitch: '+3Hz' }, // Warm, attractive PA voice
  'Rohan Mehta':    { voice: 'hi-IN-MadhurNeural',   rate: '+2%', pitch: '+5Hz' },
  'Priya Patel':    { voice: 'en-IN-NeerjaNeural',   rate: '-4%', pitch: '+2Hz' },
  'Kabir Singh':    { voice: 'en-IN-PrabhatNeural',  rate: '-3%', pitch: '-4Hz' },
  'Sneha Iyer':     { voice: 'hi-IN-SwaraNeural',    rate: '-5%', pitch: '-2Hz' },
  'Vikram Joshi':   { voice: 'en-IN-PrabhatNeural',  rate: '-2%', pitch: '-7Hz' }
};

// --- LIVE CRYSTAL-CLEAR INDIAN TTS ENDPOINT ---
app.post('/api/tts', authMiddleware, async (req, res) => {
  try {
    const { text, agent } = req.body;
    if (!text) return res.status(400).json({ error: 'Text khali hai' });
    const cfg = AGENT_VOICES[agent] || AGENT_VOICES['Aarav Sharma'];

    const tts = new MsEdgeTTS();
    await tts.setMetadata(cfg.voice, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3);

    const safeText = text.replace(/[<>&]/g, ' ');
    const ssml = `<speak version="1.0" xml:lang="hi-IN"><voice name="${cfg.voice}"><prosody rate="${cfg.rate}" pitch="${cfg.pitch}">${safeText}</prosody></voice></speak>`;
    const { audioStream } = tts.rawToStream(ssml);

    res.setHeader('Content-Type', 'audio/mpeg');
    audioStream.pipe(res);
  } catch (err) {
    res.status(500).json({ error: 'TTS Error: ' + err.message });
  }
});

// --- ASK ANY SPECIFIC AGENT BY NAME (Boss Mic / Text Q&A) ---
app.post('/api/ask-agent', authMiddleware, async (req, res) => {
  const { question, language, apiKeyOverride } = req.body;
  if (!question) return res.status(400).json({ error: 'Question zaroori hai' });

  const q = question.toLowerCase();
  let target = { name: 'Ananya Verma', role: 'PA' };
  if (q.includes('aarav') || q.includes('manager')) target = { name: 'Aarav Sharma', role: 'Manager' };
  else if (q.includes('ananya') || q.includes('pa')) target = { name: 'Ananya Verma', role: 'PA' };
  else if (q.includes('rohan') || q.includes('script')) target = { name: 'Rohan Mehta', role: 'Script Writer' };
  else if (q.includes('priya') || q.includes('video')) target = { name: 'Priya Patel', role: 'Video Producer' };
  else if (q.includes('kabir') || q.includes('thumbnail')) target = { name: 'Kabir Singh', role: 'Thumbnail Designer' };
  else if (q.includes('sneha') || q.includes('seo')) target = { name: 'Sneha Iyer', role: 'SEO & Analytics' };
  else if (q.includes('vikram') || q.includes('post')) target = { name: 'Vikram Joshi', role: 'Auto-Post Manager' };

  const activeKey = apiKeyOverride || GEMINI_API_KEY;
  if (!activeKey) {
    return res.json({
      agent: target.name,
      role: target.role,
      text: `${req.user.name} ji, main ${target.name} hoon. Aapka sawaal sun liya hai: "${question}". Gemini key set hote hi main aapko detailed jawab dunga.`
    });
  }

  try {
    const client = new GoogleGenerativeAI(activeKey);
    const model = client.getGenerativeModel({ model: MODEL_NAME });
    const prompt = `
You are ${target.name} (${target.role}) inside an Indian AI-Office live meeting.
Boss (${req.user.name}) just asked you directly: "${question}"
Reply in natural, clear, conversational ${language === 'English' ? 'Indian English' : 'simple Hindi (Devanagari script only, no English slang overload)'}.
- Keep it concise (1 to 3 short sentences).
- Do NOT say "Hi" before every name or repeat names awkwardly.
- If you are Ananya Verma (PA), be warm, sweet, caring, and respectful.
Return ONLY the spoken reply text (no JSON, no markdown).
`;
    const result = await model.generateContent(prompt);
    res.json({ agent: target.name, role: target.role, text: result.response.text().trim() });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
// Daily 10s-15s Viral 9:16 Kids 3D Cartoon Short Generator
app.post('/api/daily-short', authMiddleware, async (req, res) => {
  try {
    const { topic, duration, language, apiKeyOverride } = req.body;
    const sec = parseInt(duration, 10) === 15 ? 15 : 10;
    const activeKey = apiKeyOverride || GEMINI_API_KEY;
    if (!activeKey) return res.status(400).json({ error: 'Gemini API key missing' });

    const client = new GoogleGenerativeAI(activeKey);
    const prompt = `
You are a viral Indian kids 3D cartoon Shorts writer (like Chhota Bheem / Pixar style).
Create a super cute, colorful, funny ${sec}-second VERTICAL (9:16) cartoon story for kids.
Topic/Theme: ${topic || 'Golu, Meethi aur unka funny bandar dost aur ek jaadui cheez'}
Language for dialogues: ${language || 'Hinglish'} (simple Hindi words in Roman or Devanagari that kids love).

Rules for MAX views, subscribers & comments:
1. First 2 seconds MUST be a strong visual + verbal HOOK.
2. Characters: Golu (cute 8yo Indian boy), Meethi (cute 7yo Indian girl), Chintu (funny tiny monkey).
3. End with a quick fun question for kids/parents to comment.
4. Return STRICT JSON only (no markdown backticks):
{
  "title": "Catchy short title with 1-2 emojis",
  "hashtags": "#shorts #kids #cartoon #hindistories #3danimation",
  "seoTags": "comma separated tags",
  "commentQuestion": "Chhota sawal jo comment badhaye",
  "scenes": [
    {
      "scene": 1,
      "seconds": 5,
      "character": "hero_boy",
      "dialogue": "Hindi/Hinglish dialogue",
      "prompt_9x16": "Vertical 9:16 3D Pixar Disney colorful cartoon animation, ..., walking/running/talking/waving hands, vibrant lighting, 8k"
    }
  ]
}
Make sure total seconds of all scenes equals ${sec}. Allowed character keys: hero_boy, cute_girl, funny_friend, narrator.
`;

    const result = await generateWithFallback(client, prompt);
    const raw = result.response.text().trim().replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
    const data = JSON.parse(raw);

    res.json({
      agent: 'Rohan Mehta + Kabir Singh + Sneha Iyer',
      duration: `${sec}s`,
      aspectRatio: '9:16 (1080x1920)',
      ...data
    });
  } catch (err) {
    res.status(500).json({ error: 'Daily Short error: ' + err.message });
  }
});

app.listen(PORT, () => console.log(`AI-Office Backend running on port ${PORT} with ${MODEL_NAME}`));
