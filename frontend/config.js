// Render backend deploy karne ke baad apna URL yahan paste karein:
// Example: window.API_BASE_URL = "https://ai-office-backend.onrender.com";
window.API_BASE_URL = window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1"
  ? "http://localhost:3000"
  : "https://ai-office-social-team.onrender.com";
