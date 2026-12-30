# AI-Office Social Team (Full-Stack)

7 Animated Indian AI Agents that manage your **YouTube Channels**, **Facebook Pages**, and **Instagram Pages** with:
- **Login & Signup Authentication** (JWT + bcrypt)
- **7 Realistic Animated Agents** (lip-sync, blinking eyes, listening head nods, glowing speaking border, Hindi/Hinglish & English voice)
  1. **Aarav Sharma** — Manager
  2. **Ananya Verma** — Sweet, caring & emotionally attached PA (gives full reports)
  3. **Rohan Mehta** — Script Writer (16:9 long video + 9:16 Short/Reel cutdown)
  4. **Priya Patel** — Video Producer (FFmpeg 16:9 -> 9:16 cropper)
  5. **Kabir Singh** — Thumbnail Designer
  6. **Sneha Iyer** — SEO & Analytics
  7. **Vikram Joshi** — Auto-Post & Schedule Manager
- **Gemini API Integration** (`gemini-2.5-flash`) for live team meetings, scripts, thumbnails, and SEO
- **Persistent Team Memory** & **Multi-Account Hub**
- **Daily Auto-Schedule Cron** (runs automatically on Render backend)

---

## Folder Structure
```text
ai-office-social-team/
├── backend/
│   ├── package.json
│   ├── server.js
│   ├── .env.example
│   └── render.yaml
├── frontend/
│   ├── login.html
│   ├── index.html
│   ├── config.js
│   └── vercel.json
└── README.md
```

---

## Step 1: Push to GitHub
1. Extract this ZIP.
2. Create a new repository on GitHub (e.g., `ai-office-social-team`).
3. Upload or push all files inside `ai-office-social-team/` to your GitHub repo.

---

## Step 2: Host Backend on Render
1. Go to [render.com](https://render.com) -> **New +** -> **Web Service**.
2. Connect your GitHub repo.
3. Settings:
   - **Root Directory:** `backend`
   - **Build Command:** `npm install`
   - **Start Command:** `npm start`
4. Add Environment Variables in Render:
   - `PORT` = `10000`
   - `JWT_SECRET` = `apna_koi_bhi_strong_secret_key`
   - `GEMINI_API_KEY` = `your_gemini_api_key`
   - `FRONTEND_URL` = `https://your-vercel-domain.vercel.app` (update after Step 3)
5. Deploy! Copy your Render backend URL (e.g. `https://ai-office-backend.onrender.com`).

---

## Step 3: Host Frontend on Vercel
1. Open `frontend/config.js` and replace `API_BASE_URL` with your Render backend URL:
   ```js
   window.API_BASE_URL = "https://ai-office-backend.onrender.com";
   ```
2. Go to [vercel.com](https://vercel.com) -> **Add New Project**.
3. Import the same GitHub repo.
4. Set **Root Directory** to `frontend`.
5. Click **Deploy**!
6. Open your Vercel URL -> **Signup** -> Enter your AI-Office!
