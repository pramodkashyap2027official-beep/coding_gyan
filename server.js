import express from "express";
import helmet from "helmet";
import cookieParser from "cookie-parser";
import rateLimit from "express-rate-limit";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import Database from "better-sqlite3";
import dotenv from "dotenv";
import fs from "node:fs";
import crypto from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";

dotenv.config();
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3000);
const dataDir = path.resolve(__dirname, "data");
fs.mkdirSync(dataDir, { recursive: true });
// For local development, create and persist a private signing key automatically.
// Production deployments should provide JWT_SECRET through the hosting environment.
let JWT_SECRET = process.env.JWT_SECRET;
if (!JWT_SECRET && process.env.NODE_ENV !== "production") {
  const secretFile = path.join(dataDir, ".jwt-secret");
  if (!fs.existsSync(secretFile)) fs.writeFileSync(secretFile, crypto.randomBytes(48).toString("hex"), { mode: 0o600 });
  JWT_SECRET = fs.readFileSync(secretFile, "utf8").trim();
}
if (!JWT_SECRET || JWT_SECRET.length < 32) {
  console.error("Set JWT_SECRET (at least 32 characters) in the production environment.");
  process.exit(1);
}
const db = new Database(process.env.DATABASE_FILE || path.join(dataDir, "coding-gyan.sqlite"));
db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");
db.exec(`
CREATE TABLE IF NOT EXISTS users (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 name TEXT NOT NULL,
 email TEXT NOT NULL UNIQUE COLLATE NOCASE,
 password_hash TEXT NOT NULL,
 role TEXT NOT NULL DEFAULT 'student' CHECK(role IN ('student','teacher','admin')),
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 gender TEXT NOT NULL DEFAULT '', city TEXT NOT NULL DEFAULT '', dob TEXT NOT NULL DEFAULT '', mobile TEXT NOT NULL DEFAULT '', education TEXT NOT NULL DEFAULT '', institution TEXT NOT NULL DEFAULT '', learning_goal TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS courses (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 slug TEXT NOT NULL UNIQUE, title TEXT NOT NULL, category TEXT NOT NULL,
 level TEXT NOT NULL, description TEXT NOT NULL, lessons INTEGER NOT NULL DEFAULT 0,
 price_paise INTEGER NOT NULL DEFAULT 0, thumbnail TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS enrollments (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 course_id INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
 progress INTEGER NOT NULL DEFAULT 0 CHECK(progress BETWEEN 0 AND 100),
 enrolled_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE(user_id, course_id)
);
CREATE TABLE IF NOT EXISTS quiz_attempts (
 id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 quiz_slug TEXT NOT NULL, score INTEGER NOT NULL, total INTEGER NOT NULL,
 attempted_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS lessons (
 id INTEGER PRIMARY KEY AUTOINCREMENT, course_id INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
 title TEXT NOT NULL, video_url TEXT, notes TEXT, position INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS assignments (
 id INTEGER PRIMARY KEY AUTOINCREMENT, course_id INTEGER REFERENCES courses(id) ON DELETE SET NULL,
 title TEXT NOT NULL, instructions TEXT NOT NULL, due_date TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS submissions (
 id INTEGER PRIMARY KEY AUTOINCREMENT, assignment_id INTEGER NOT NULL REFERENCES assignments(id) ON DELETE CASCADE,
 user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, answer TEXT NOT NULL,
 submitted_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, UNIQUE(assignment_id,user_id)
);
CREATE TABLE IF NOT EXISTS announcements (
 id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, body TEXT NOT NULL,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS discussions (
 id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 message TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS lesson_completions (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 lesson_id INTEGER NOT NULL REFERENCES lessons(id) ON DELETE CASCADE,
 completed_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE(user_id, lesson_id)
);
CREATE TABLE IF NOT EXISTS certificates (
 id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 course_id INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
 certificate_code TEXT NOT NULL UNIQUE, issued_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 status TEXT NOT NULL DEFAULT 'valid' CHECK(status IN ('valid','revoked')),
 UNIQUE(user_id,course_id)
);
CREATE TABLE IF NOT EXISTS payments (
 id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 course_id INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE, amount_paise INTEGER NOT NULL,
 status TEXT NOT NULL DEFAULT 'pending', provider_reference TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS chat_messages (
 id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
 role TEXT NOT NULL CHECK(role IN ('user','assistant')), content TEXT NOT NULL,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
`);
// Safe additive migration for databases created by earlier Coding Gyan builds.
const existingUserColumns = new Set(db.prepare("PRAGMA table_info(users)").all().map(x=>x.name));
for (const [column, definition] of [["gender","TEXT NOT NULL DEFAULT ''"],["city","TEXT NOT NULL DEFAULT ''"],["dob","TEXT NOT NULL DEFAULT ''"],["mobile","TEXT NOT NULL DEFAULT ''"],["education","TEXT NOT NULL DEFAULT ''"],["institution","TEXT NOT NULL DEFAULT ''"],["learning_goal","TEXT NOT NULL DEFAULT ''"]]) {
 if (!existingUserColumns.has(column)) db.exec(`ALTER TABLE users ADD COLUMN ${column} ${definition}`);
}
const certColumns = db.prepare("PRAGMA table_info(certificates)").all().map(x=>x.name);
if (!certColumns.includes("status")) db.exec("ALTER TABLE certificates ADD COLUMN status TEXT NOT NULL DEFAULT 'valid'");

const seed = db.prepare(`INSERT OR IGNORE INTO courses(slug,title,category,level,description,lessons,price_paise,thumbnail) VALUES(?,?,?,?,?,?,?,?)`);
[
 ["cpp-dsa","C++ & DSA Masterclass","Programming","Beginner to Advanced","Build programming foundations and master data structures, algorithms and interview problem solving.",48,0,""],
 ["python","Python Programming","Programming","Beginner","Learn Python fundamentals, functions, collections and practical projects.",32,0,""],
 ["full-stack","Full Stack Web Development","Development","Beginner to Advanced","Build responsive websites and full-stack applications with modern web technologies.",64,0,""],
 ["ai-ml","AI & Machine Learning","Artificial Intelligence","Intermediate","Learn machine learning concepts, model evaluation and practical AI workflows.",40,0,""],
 ["genai-llm","Generative AI & LLM Engineering","Artificial Intelligence","Intermediate","Explore prompting, embeddings, RAG and LLM-powered applications.",26,0,""],
 ["sql-dbms","SQL & DBMS","Computer Science","Beginner","Understand relational databases, SQL queries and database design.",24,0,""]
].forEach(x=>seed.run(...x));

if(process.env.ADMIN_EMAIL) db.prepare("UPDATE users SET role='admin' WHERE email=?").run(process.env.ADMIN_EMAIL.trim().toLowerCase());
const app = express();
app.disable("x-powered-by");
app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.json({ limit: "32kb", verify:(req,res,buf)=>{req.rawBody=Buffer.from(buf);} }));
app.use(cookieParser());
app.use(express.static(path.join(__dirname, "public")));
const authLimiter = rateLimit({ windowMs: 15*60*1000, limit: 12, standardHeaders: "draft-7", legacyHeaders: false });
const chatLimiter = rateLimit({ windowMs: 60*1000, limit: 20, standardHeaders: "draft-7", legacyHeaders: false });

function makeToken(user) {
 return jwt.sign({ sub: user.id, role: user.role }, JWT_SECRET, { expiresIn: "7d" });
}
function setSession(res, user) {
 res.cookie("cg_session", makeToken(user), {
  httpOnly: true, secure: process.env.NODE_ENV === "production",
  sameSite: "lax", maxAge: 7*24*60*60*1000, path: "/"
 });
}
function auth(req,res,next) {
 const token = req.cookies.cg_session;
 if (!token) return res.status(401).json({error:"Please log in to continue."});
 try { req.user = jwt.verify(token, JWT_SECRET); next(); }
 catch { res.clearCookie("cg_session"); return res.status(401).json({error:"Session expired. Please log in again."}); }
}
function safeUser(row) { return { id:row.id, name:row.name, email:row.email, role:row.role, createdAt:row.created_at, gender:row.gender || "", city:row.city || "", dob:row.dob || "", mobile:row.mobile || "", education:row.education || "", institution:row.institution || "", learningGoal:row.learning_goal || "" }; }
app.get("/api/health", (_req,res)=>res.json({ok:true,service:"Coding Gyan API"}));
app.post("/api/auth/register", authLimiter, async (req,res)=>{
 const name = String(req.body?.name || "").trim();
 const email = String(req.body?.email || "").trim().toLowerCase();
 const password = String(req.body?.password || "");
 const gender = String(req.body?.gender || "").trim();
 const city = String(req.body?.city || "").trim();
 const dob = String(req.body?.dob || "").trim();
 const mobile = String(req.body?.mobile || "").replace(/[\s()-]/g, "");
 const education = String(req.body?.education || "").trim();
 const institution = String(req.body?.institution || "").trim();
 const learningGoal = String(req.body?.learningGoal || "").trim();
 if (name.length < 2 || name.length > 70) return res.status(400).json({error:"Name must be 2–70 characters."});
 if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 190) return res.status(400).json({error:"Enter a valid email address."});
 if (password.length < 8 || password.length > 100) return res.status(400).json({error:"Password must be 8–100 characters."});
 if (!gender || gender.length > 40) return res.status(400).json({error:"Please select your gender or prefer not to say."});
 if (city.length < 2 || city.length > 100) return res.status(400).json({error:"Please enter your city."});
 if (!/^\d{4}-\d{2}-\d{2}$/.test(dob) || Number.isNaN(Date.parse(dob)) || dob > new Date().toISOString().slice(0,10)) return res.status(400).json({error:"Please enter a valid date of birth."});
 if (!/^\+?\d{10,15}$/.test(mobile)) return res.status(400).json({error:"Enter a valid mobile number with country code if needed."});
 if (education.length > 100 || institution.length > 140 || learningGoal.length > 300) return res.status(400).json({error:"Please shorten the optional profile details."});
 try {
  const hash = await bcrypt.hash(password, 12);
  const role = process.env.ADMIN_EMAIL && email === process.env.ADMIN_EMAIL.trim().toLowerCase() ? "admin" : "student";
  const result = db.prepare("INSERT INTO users(name,email,password_hash,role,gender,city,dob,mobile,education,institution,learning_goal) VALUES(?,?,?,?,?,?,?,?,?,?,?)").run(name,email,hash,role,gender,city,dob,mobile,education,institution,learningGoal);
  const user = db.prepare("SELECT * FROM users WHERE id=?").get(result.lastInsertRowid);
  setSession(res,user); res.status(201).json({user:safeUser(user)});
 } catch(e) {
  if (String(e.code)==="SQLITE_CONSTRAINT_UNIQUE") return res.status(409).json({error:"An account with this email already exists."});
  console.error(e); res.status(500).json({error:"Could not create account."});
 }
});
app.post("/api/auth/login", authLimiter, async (req,res)=>{
 const email = String(req.body?.email || "").trim().toLowerCase();
 const password = String(req.body?.password || "");
 const user = db.prepare("SELECT * FROM users WHERE email=?").get(email);
 if (!user || !(await bcrypt.compare(password,user.password_hash))) return res.status(401).json({error:"Email or password is incorrect."});
 setSession(res,user); res.json({user:safeUser(user)});
});
app.put("/api/me/profile", auth, (req,res)=>{
 const name=String(req.body?.name || "").trim(), gender=String(req.body?.gender || "").trim(), city=String(req.body?.city || "").trim(), dob=String(req.body?.dob || "").trim(), mobile=String(req.body?.mobile || "").replace(/[\s()-]/g, ""), education=String(req.body?.education || "").trim(), institution=String(req.body?.institution || "").trim(), learningGoal=String(req.body?.learningGoal || "").trim();
 if(name.length<2 || name.length>70) return res.status(400).json({error:"Name must be 2–70 characters."});
 if(!gender || gender.length>40) return res.status(400).json({error:"Please select a gender option."});
 if(city.length<2 || city.length>100) return res.status(400).json({error:"Please enter your city."});
 if(!/^\d{4}-\d{2}-\d{2}$/.test(dob) || Number.isNaN(Date.parse(dob)) || dob>new Date().toISOString().slice(0,10)) return res.status(400).json({error:"Please enter a valid date of birth."});
 if(!/^\+?\d{10,15}$/.test(mobile)) return res.status(400).json({error:"Enter a valid mobile number."});
 if(education.length>100 || institution.length>140 || learningGoal.length>300) return res.status(400).json({error:"Please shorten the optional details."});
 db.prepare("UPDATE users SET name=?,gender=?,city=?,dob=?,mobile=?,education=?,institution=?,learning_goal=? WHERE id=?").run(name,gender,city,dob,mobile,education,institution,learningGoal,req.user.sub);
 const user=db.prepare("SELECT * FROM users WHERE id=?").get(req.user.sub); res.json({user:safeUser(user)});
});
app.post("/api/auth/logout", (_req,res)=>{res.clearCookie("cg_session",{path:"/"});res.json({ok:true});});
app.get("/api/auth/me", auth, (req,res)=>{
 const user = db.prepare("SELECT * FROM users WHERE id=?").get(req.user.sub);
 if (!user) return res.status(401).json({error:"Account not found."});
 res.json({user:safeUser(user)});
});
app.get("/api/courses", (_req,res)=>res.json({courses:db.prepare("SELECT id,slug,title,category,level,description,lessons,price_paise AS pricePaise FROM courses ORDER BY id").all()}));
app.post("/api/courses/:id/enroll", auth, (req,res)=>{
 const course = db.prepare("SELECT id,price_paise FROM courses WHERE id=?").get(Number(req.params.id));
 if (!course) return res.status(404).json({error:"Course not found."});
 if (course.price_paise > 0) return res.status(402).json({error:"This is a paid course. Complete checkout to enroll."});
 db.prepare("INSERT OR IGNORE INTO enrollments(user_id,course_id) VALUES(?,?)").run(req.user.sub,course.id);
 res.status(201).json({ok:true});
});
app.get("/api/me/dashboard", auth, (req,res)=>{
 const courses = db.prepare(`SELECT c.id,c.slug,c.title,c.category,c.level,c.description,c.lessons,e.progress
 FROM enrollments e JOIN courses c ON c.id=e.course_id WHERE e.user_id=? ORDER BY e.enrolled_at DESC`).all(req.user.sub);
 const attempts = db.prepare("SELECT quiz_slug,score,total,attempted_at FROM quiz_attempts WHERE user_id=? ORDER BY attempted_at DESC LIMIT 10").all(req.user.sub);
 res.json({courses,attempts});
});
app.post("/api/quiz/attempt", auth, (req,res)=>{
 const slug=String(req.body?.quizSlug||"").slice(0,80), score=Number(req.body?.score), total=Number(req.body?.total);
 if(!slug || !Number.isInteger(score)||!Number.isInteger(total)||total<1||score<0||score>total||total>100) return res.status(400).json({error:"Invalid quiz result."});
 const info=db.prepare("INSERT INTO quiz_attempts(user_id,quiz_slug,score,total) VALUES(?,?,?,?)").run(req.user.sub,slug,score,total);
 res.status(201).json({id:info.lastInsertRowid,score,total});
});

function staffOnly(req,res,next){ if(!["admin","teacher"].includes(req.user?.role)) return res.status(403).json({error:"Teacher or admin access required."}); next(); }
app.get("/api/announcements", (_req,res)=>res.json({items:db.prepare("SELECT * FROM announcements ORDER BY id DESC LIMIT 30").all()}));
app.post("/api/announcements", auth, staffOnly, (req,res)=>{
 const title=String(req.body?.title||"").trim(), body=String(req.body?.body||"").trim();
 if(!title||!body||title.length>120||body.length>2000) return res.status(400).json({error:"Enter a title and announcement."});
 const r=db.prepare("INSERT INTO announcements(title,body) VALUES(?,?)").run(title,body);
 res.status(201).json({id:r.lastInsertRowid});
});
app.get("/api/assignments", (req,res)=>{
 let userId=null;
 if(req.cookies.cg_session){try{userId=jwt.verify(req.cookies.cg_session,JWT_SECRET).sub}catch{}}
 const items=userId
  ? db.prepare(`SELECT a.*,c.title AS course_title,s.submitted_at,s.answer AS submitted_answer FROM assignments a LEFT JOIN courses c ON c.id=a.course_id LEFT JOIN submissions s ON s.assignment_id=a.id AND s.user_id=? ORDER BY a.id DESC`).all(userId)
  : db.prepare("SELECT a.*,c.title AS course_title,NULL AS submitted_at,NULL AS submitted_answer FROM assignments a LEFT JOIN courses c ON c.id=a.course_id ORDER BY a.id DESC").all();
 res.json({items});
});
app.post("/api/assignments", auth, staffOnly, (req,res)=>{
 const title=String(req.body?.title||"").trim(), instructions=String(req.body?.instructions||"").trim(), courseId=Number(req.body?.courseId)||null;
 if(!title||!instructions) return res.status(400).json({error:"Title and instructions are required."});
 const r=db.prepare("INSERT INTO assignments(course_id,title,instructions,due_date) VALUES(?,?,?,?)").run(courseId,title,instructions,String(req.body?.dueDate||"")||null);
 res.status(201).json({id:r.lastInsertRowid});
});
app.post("/api/assignments/:id/submit", auth, (req,res)=>{
 const answer=String(req.body?.answer||"").trim(), id=Number(req.params.id);
 if(!answer||answer.length>10000) return res.status(400).json({error:"Submission must be 1–10000 characters."});
 const a=db.prepare("SELECT id FROM assignments WHERE id=?").get(id); if(!a)return res.status(404).json({error:"Assignment not found."});
 db.prepare("INSERT INTO submissions(assignment_id,user_id,answer) VALUES(?,?,?) ON CONFLICT(assignment_id,user_id) DO UPDATE SET answer=excluded.answer,submitted_at=CURRENT_TIMESTAMP").run(id,req.user.sub,answer);
 res.json({ok:true});
});
app.get("/api/community", (_req,res)=>res.json({items:db.prepare("SELECT d.id,d.message,d.created_at,u.name FROM discussions d JOIN users u ON u.id=d.user_id ORDER BY d.id DESC LIMIT 50").all()}));
app.post("/api/community", auth, (req,res)=>{
 const message=String(req.body?.message||"").trim(); if(!message||message.length>1500)return res.status(400).json({error:"Message must be 1–1500 characters."});
 const r=db.prepare("INSERT INTO discussions(user_id,message) VALUES(?,?)").run(req.user.sub,message);res.status(201).json({id:r.lastInsertRowid});
});
function certificateCode(userId, courseId){
 const token=crypto.randomBytes(5).toString("hex").toUpperCase();
 return `CG-${String(courseId).padStart(3,"0")}-${String(userId).padStart(5,"0")}-${token}`;
}
function issueCertificateIfComplete(userId, courseId){
 const course=db.prepare("SELECT id,title FROM courses WHERE id=?").get(courseId);
 if(!course) return null;
 const counts=db.prepare(`SELECT COUNT(*) AS total,
  SUM(CASE WHEN lc.id IS NOT NULL THEN 1 ELSE 0 END) AS completed
  FROM lessons l LEFT JOIN lesson_completions lc ON lc.lesson_id=l.id AND lc.user_id=?
  WHERE l.course_id=?`).get(userId,courseId);
 // No certificate until the course has at least one published lesson and all are completed.
 if(!counts.total || counts.completed!==counts.total) return null;
 const existing=db.prepare("SELECT * FROM certificates WHERE user_id=? AND course_id=?").get(userId,courseId);
 if(existing) return existing;
 const code=certificateCode(userId,courseId);
 db.prepare("INSERT INTO certificates(user_id,course_id,certificate_code) VALUES(?,?,?)").run(userId,courseId,code);
 return db.prepare("SELECT * FROM certificates WHERE user_id=? AND course_id=?").get(userId,courseId);
}
app.get("/api/certificates", auth, (req,res)=>{
 const items=db.prepare(`SELECT ce.certificate_code,ce.issued_at,ce.status,c.title,c.id AS course_id
 FROM certificates ce JOIN courses c ON c.id=ce.course_id WHERE ce.user_id=? ORDER BY ce.id DESC`).all(req.user.sub);
 res.json({items:items.map(x=>({...x,verifyUrl:`${process.env.PUBLIC_BASE_URL||`${req.protocol}://${req.get('host')}`}/verify/${encodeURIComponent(x.certificate_code)}`}))});
});
app.get("/api/certificates/eligible", auth, (req,res)=>{
 const items=db.prepare(`SELECT c.id AS course_id,c.title,COUNT(l.id) AS total,
 SUM(CASE WHEN lc.id IS NOT NULL THEN 1 ELSE 0 END) AS completed
 FROM enrollments e JOIN courses c ON c.id=e.course_id
 LEFT JOIN lessons l ON l.course_id=c.id
 LEFT JOIN lesson_completions lc ON lc.lesson_id=l.id AND lc.user_id=e.user_id
 WHERE e.user_id=? GROUP BY c.id ORDER BY c.title`).all(req.user.sub);
 // Repair any missed issuance: if every published lesson is already complete, issue once.
 for (const item of items) {
   if (item.total > 0 && Number(item.completed || 0) === Number(item.total)) {
     issueCertificateIfComplete(req.user.sub, item.course_id);
   }
 }
 res.json({items:items.map(x=>({...x,completed:Number(x.completed||0),progress:x.total?Math.round(Number(x.completed||0)/x.total*100):0,certificateEligible:x.total>0&&Number(x.completed||0)===Number(x.total),needsLessons:Number(x.total)===0}))});
});
app.post("/api/courses/:courseId/lessons/:lessonId/complete", auth, (req,res)=>{
 const courseId=Number(req.params.courseId), lessonId=Number(req.params.lessonId);
 const enrolled=db.prepare("SELECT id FROM enrollments WHERE user_id=? AND course_id=?").get(req.user.sub,courseId);
 const lesson=db.prepare("SELECT id FROM lessons WHERE id=? AND course_id=?").get(lessonId,courseId);
 if(!enrolled) return res.status(403).json({error:"Enroll in this course first."});
 if(!lesson) return res.status(404).json({error:"Lesson not found for this course."});
 db.prepare("INSERT OR IGNORE INTO lesson_completions(user_id,lesson_id) VALUES(?,?)").run(req.user.sub,lessonId);
 const counts=db.prepare(`SELECT COUNT(*) AS total,SUM(CASE WHEN lc.id IS NOT NULL THEN 1 ELSE 0 END) AS completed
 FROM lessons l LEFT JOIN lesson_completions lc ON lc.lesson_id=l.id AND lc.user_id=? WHERE l.course_id=?`).get(req.user.sub,courseId);
 const progress=counts.total?Math.round(counts.completed/counts.total*100):0;
 db.prepare("UPDATE enrollments SET progress=? WHERE user_id=? AND course_id=?").run(progress,req.user.sub,courseId);
 const certificate=progress===100?issueCertificateIfComplete(req.user.sub,courseId):null;
 res.json({ok:true,progress,completed:counts.completed,total:counts.total,certificateIssued:!!certificate,certificateCode:certificate?.certificate_code||null});
});
app.get("/api/certificates/:code", auth, (req,res)=>{
 const c=db.prepare(`SELECT ce.certificate_code,ce.issued_at,ce.status,ce.user_id,ce.course_id,u.name,c.title
 FROM certificates ce JOIN users u ON u.id=ce.user_id JOIN courses c ON c.id=ce.course_id
 WHERE ce.certificate_code=? AND ce.user_id=?`).get(String(req.params.code),req.user.sub);
 if(!c) return res.status(404).json({error:"Certificate not found."});
 res.json({certificate:c,verifyUrl:`${process.env.PUBLIC_BASE_URL||`${req.protocol}://${req.get('host')}`}/verify/${encodeURIComponent(c.certificate_code)}`});
});
app.get("/certificate/:code", auth, (req,res)=>{
 const c=db.prepare(`SELECT ce.certificate_code,ce.issued_at,ce.status,u.name,c.title FROM certificates ce JOIN users u ON u.id=ce.user_id JOIN courses c ON c.id=ce.course_id WHERE ce.certificate_code=? AND ce.user_id=?`).get(String(req.params.code),req.user.sub);
 const escHtml=v=>String(v??"").replace(/[&<>"']/g,ch=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[ch]));
 if(!c) return res.status(404).send("Certificate not found.");
 const verifyUrl=`${process.env.PUBLIC_BASE_URL||`${req.protocol}://${req.get('host')}`}/verify/${encodeURIComponent(c.certificate_code)}`;
 res.type("html").send(`<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Coding Gyan Certificate</title><script src="https://cdnjs.cloudflare.com/ajax/libs/qrcodejs/1.0.0/qrcode.min.js"></script><style>*{box-sizing:border-box}body{margin:0;background:#eef1f8;color:#15234b;font-family:Georgia,serif}.toolbar{padding:16px;text-align:center;font-family:Arial}.toolbar button{background:#18275b;color:#fff;border:0;border-radius:9px;padding:12px 20px;font-weight:bold;cursor:pointer}.sheet{width:min(1100px,94vw);min-height:720px;margin:20px auto;background:#fff;border:12px solid #18275b;outline:3px solid #8e73ed;outline-offset:-23px;padding:62px 70px;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;position:relative}.brand{font:800 18px Arial;letter-spacing:5px;color:#18275b}.tag{font:12px Arial;letter-spacing:3px;color:#7258d8;margin-top:8px}.rule{width:75%;height:2px;background:linear-gradient(90deg,transparent,#8e73ed,transparent);margin:28px}.eyebrow{font:13px Arial;letter-spacing:5px;color:#62708e}.heading{font-size:54px;letter-spacing:5px;margin:10px 0;color:#18275b}.sub{font:14px Arial;letter-spacing:4px;color:#7258d8}.student{font-size:42px;color:#18275b;border-bottom:1px solid #c7cce0;padding:0 30px 12px;min-width:55%}.copy{font:16px Arial;color:#53617b;line-height:1.7;max-width:700px;margin:20px auto}.course{font-size:28px;color:#5b49b7;font-weight:bold}.meta{font:12px Arial;color:#64718a;margin-top:20px}.bottom{display:flex;align-items:end;justify-content:space-between;width:100%;margin-top:48px;font:12px Arial;color:#53617b}.signature{border-top:1px solid #8c96ac;padding-top:8px;min-width:180px}.qr{display:flex;flex-direction:column;align-items:center;gap:6px}.qr small{font-size:9px}.code{font:11px monospace;color:#65718a;margin-top:20px}@media print{body{background:#fff}.toolbar{display:none}.sheet{width:100%;height:190mm;min-height:0;margin:0;border-width:10px;break-inside:avoid;box-shadow:none}@page{size:A4 landscape;margin:8mm}}@media(max-width:650px){.sheet{padding:40px 24px;min-height:600px}.heading{font-size:34px}.student{font-size:27px}.bottom{gap:14px;flex-wrap:wrap}.copy{font-size:13px}}</style></head><body><div class="toolbar"><button onclick="window.print()">Download / Save as PDF</button> <span style="font:12px Arial;color:#65718a">In print settings choose “Save as PDF”.</span></div><main class="sheet"><div class="brand">CODING GYAN</div><div class="tag">LEARN · CODE · BUILD · GROW</div><div class="rule"></div><div class="eyebrow">CERTIFICATE</div><div class="heading">OF COMPLETION</div><div class="sub">PROUDLY PRESENTED TO</div><div class="student">${escHtml(c.name)}</div><p class="copy">For successfully completing all published lessons of the following course on Coding Gyan.</p><div class="course">${escHtml(c.title)}</div><div class="meta">Issued on ${escHtml(c.issued_at)}</div><div class="bottom"><div class="signature">FOUNDER &amp; CEO<br><b>CODING GYAN</b></div><div class="qr"><div id="qrcode"></div><small>SCAN TO VERIFY</small></div><div class="signature">CERTIFICATE ID<br><b>${escHtml(c.certificate_code)}</b></div></div><div class="code">This is a private course completion certificate. Not a government or university-accredited qualification.</div></main><script>if(window.QRCode)new QRCode(document.getElementById('qrcode'),{text:${JSON.stringify(verifyUrl)},width:92,height:92,colorDark:'#18275b',colorLight:'#ffffff',correctLevel:QRCode.CorrectLevel.M});</script></body></html>`);
});
app.get("/certificate-sample", (req,res)=>{
 const sampleVerify = `${process.env.PUBLIC_BASE_URL || `${req.protocol}://${req.get('host')}`}/verify/CG-SAMPLE-00001`;
 res.type("html").send(`<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Sample Certificate | Coding Gyan</title><style>*{box-sizing:border-box}body{margin:0;background:#eef1f8;color:#15234b;font-family:Georgia,serif}.toolbar{padding:16px;text-align:center;font:13px Arial}.toolbar button{background:#18275b;color:#fff;border:0;border-radius:9px;padding:12px 20px;font-weight:bold;cursor:pointer}.sheet{width:min(1100px,94vw);min-height:720px;margin:20px auto;background:#fff;border:12px solid #18275b;outline:3px solid #8e73ed;outline-offset:-23px;padding:62px 70px;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center}.brand{font:800 18px Arial;letter-spacing:5px}.tag{font:12px Arial;letter-spacing:3px;color:#7258d8;margin-top:8px}.rule{width:75%;height:2px;background:linear-gradient(90deg,transparent,#8e73ed,transparent);margin:28px}.eyebrow,.sub{font:13px Arial;letter-spacing:5px;color:#62708e}.heading{font-size:54px;letter-spacing:5px;margin:10px 0}.student{font-size:42px;color:#18275b;border-bottom:1px solid #c7cce0;padding:0 30px 12px;min-width:55%}.copy{font:16px Arial;color:#53617b;line-height:1.7;max-width:700px;margin:20px auto}.course{font-size:28px;color:#5b49b7;font-weight:bold}.meta{font:12px Arial;color:#64718a;margin-top:20px}.bottom{display:flex;align-items:end;justify-content:space-between;width:100%;margin-top:48px;font:12px Arial;color:#53617b}.signature{border-top:1px solid #8c96ac;padding-top:8px;min-width:180px}.code{font:11px monospace;color:#65718a;margin-top:20px}.sample{font:12px Arial;color:#a33;background:#fff0f0;padding:8px 12px;border-radius:20px;margin-top:15px}@media print{body{background:#fff}.toolbar{display:none}.sheet{width:100%;height:190mm;min-height:0;margin:0;border-width:10px}@page{size:A4 landscape;margin:8mm}}@media(max-width:650px){.sheet{padding:40px 24px;min-height:600px}.heading{font-size:34px}.student{font-size:27px}.bottom{gap:14px;flex-wrap:wrap}.copy{font-size:13px}}</style></head><body><div class="toolbar"><button onclick="window.print()">Print / Save sample as PDF</button></div><main class="sheet"><div class="brand">CODING GYAN</div><div class="tag">LEARN · CODE · BUILD · GROW</div><div class="rule"></div><div class="eyebrow">CERTIFICATE</div><div class="heading">OF COMPLETION</div><div class="sub">PROUDLY PRESENTED TO</div><div class="student">Aarav Kumar</div><p class="copy">For successfully completing all published lessons of the following course on Coding Gyan.</p><div class="course">C++ &amp; DSA Masterclass</div><div class="meta">Issued on 31 December 2026</div><div class="bottom"><div class="signature">FOUNDER &amp; CEO<br><b>CODING GYAN</b></div><div class="signature">CERTIFICATE ID<br><b>CG-SAMPLE-00001</b></div></div><div class="code">This is a visual sample only. It is not an issued certificate and cannot be verified.</div><div class="sample">SAMPLE · NOT VALID FOR CREDENTIAL USE</div></main></body></html>`);
});

app.get("/verify/:code", (req,res)=>{
 const c=db.prepare(`SELECT ce.certificate_code,ce.issued_at,ce.status,u.name,c.title
 FROM certificates ce JOIN users u ON u.id=ce.user_id JOIN courses c ON c.id=ce.course_id WHERE ce.certificate_code=?`).get(String(req.params.code));
 const escHtml=v=>String(v??"").replace(/[&<>"']/g,ch=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[ch]));
 if(!c) return res.status(404).type("html").send("<!doctype html><title>Certificate not found</title><h1>Certificate not found</h1><p>This certificate ID is not present in Coding Gyan records.</p>");
 const valid=c.status==="valid", base=process.env.PUBLIC_BASE_URL||`${req.protocol}://${req.get('host')}`;
 res.type("html").send(`<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Verify ${escHtml(c.certificate_code)} | Coding Gyan</title><style>body{font-family:Arial,sans-serif;background:#f3f5fb;margin:0;padding:30px;color:#17213b}.card{max-width:680px;margin:7vh auto;background:#fff;border:1px solid #dce2ef;border-radius:18px;padding:32px;box-shadow:0 15px 50px #1b2b5012}h1{color:#172b5b}.status{display:inline-block;padding:8px 13px;border-radius:20px;background:${valid?'#e7f8ef':'#fff0f0'};color:${valid?'#167545':'#b42318'};font-weight:bold}.muted{color:#65718a}.id{font-family:monospace;background:#f2f4f9;padding:10px;border-radius:8px}</style></head><body><main class="card"><p class="muted">CODING GYAN · CERTIFICATE VERIFICATION</p><h1>${valid?'Certificate verified':'Certificate revoked'}</h1><span class="status">${valid?'VALID':'REVOKED'}</span><p>This record ${valid?'matches':'is marked revoked in'} Coding Gyan's certificate registry.</p><h2>${escHtml(c.name)}</h2><p>Course completed: <b>${escHtml(c.title)}</b></p><p>Issue date: ${escHtml(c.issued_at)}</p><p class="id">Certificate ID: ${escHtml(c.certificate_code)}</p><p class="muted">Verification URL: ${escHtml(base+req.originalUrl)}</p><p class="muted">This is a private course completion certificate issued by Coding Gyan. It does not represent government or university accreditation.</p></main></body></html>`);
});
app.get("/api/admin/certificates",auth,adminOnly,(req,res)=>res.json({items:db.prepare(`SELECT ce.id,ce.certificate_code,ce.issued_at,ce.status,u.name,u.email,c.title FROM certificates ce JOIN users u ON u.id=ce.user_id JOIN courses c ON c.id=ce.course_id ORDER BY ce.id DESC LIMIT 500`).all()}));
app.patch("/api/admin/certificates/:code/revoke",auth,adminOnly,(req,res)=>{const r=db.prepare("UPDATE certificates SET status='revoked' WHERE certificate_code=?").run(String(req.params.code));if(!r.changes)return res.status(404).json({error:"Certificate not found."});res.json({ok:true,status:"revoked"});});

// Razorpay order creation and signature verification; secrets stay on the server.
app.post("/api/payments/create-order",auth,async(req,res)=>{const course=db.prepare("SELECT id,title,price_paise FROM courses WHERE id=?").get(Number(req.body?.courseId));if(!course)return res.status(404).json({error:"Course not found."});if(!course.price_paise)return res.status(400).json({error:"This course is free."});if(!process.env.RAZORPAY_KEY_ID||!process.env.RAZORPAY_KEY_SECRET)return res.status(503).json({error:"Razorpay keys are not configured on server."});try{const h=Buffer.from(`${process.env.RAZORPAY_KEY_ID}:${process.env.RAZORPAY_KEY_SECRET}`).toString("base64");const rr=await fetch("https://api.razorpay.com/v1/orders",{method:"POST",headers:{Authorization:`Basic ${h}`,"Content-Type":"application/json"},body:JSON.stringify({amount:course.price_paise,currency:"INR",receipt:`cg_${req.user.sub}_${course.id}_${Date.now()}`,notes:{userId:String(req.user.sub),courseId:String(course.id)}})});const o=await rr.json();if(!rr.ok)throw Error(o.error?.description||"Razorpay order failed");const r=db.prepare("INSERT INTO payments(user_id,course_id,amount_paise,status,provider_reference) VALUES(?,?,?,'pending',?)").run(req.user.sub,course.id,course.price_paise,o.id);res.status(201).json({paymentId:r.lastInsertRowid,orderId:o.id,amount:o.amount,currency:o.currency,keyId:process.env.RAZORPAY_KEY_ID,courseName:course.title});}catch(e){res.status(502).json({error:e.message});}});
app.post("/api/payments/verify",auth,(req,res)=>{const {razorpay_order_id,razorpay_payment_id,razorpay_signature}=req.body||{};if(!razorpay_order_id||!razorpay_payment_id||!razorpay_signature||!process.env.RAZORPAY_KEY_SECRET)return res.status(400).json({error:"Payment verification data incomplete."});const p=db.prepare("SELECT * FROM payments WHERE provider_reference=? AND user_id=?").get(razorpay_order_id,req.user.sub);if(!p)return res.status(404).json({error:"Order not found."});const sig=crypto.createHmac("sha256",process.env.RAZORPAY_KEY_SECRET).update(`${razorpay_order_id}|${razorpay_payment_id}`).digest("hex"),a=Buffer.from(sig),b=Buffer.from(razorpay_signature);if(a.length!==b.length||!crypto.timingSafeEqual(a,b))return res.status(400).json({error:"Invalid payment signature."});db.prepare("UPDATE payments SET status='paid' WHERE id=?").run(p.id);db.prepare("INSERT OR IGNORE INTO enrollments(user_id,course_id) VALUES(?,?)").run(req.user.sub,p.course_id);res.json({ok:true,message:"Payment verified; course access activated."});});
app.post("/api/payments/webhook",(req,res,next)=>next(),(req,res)=>{const secret=process.env.RAZORPAY_WEBHOOK_SECRET,sig=req.headers["x-razorpay-signature"];if(!secret||!sig)return res.status(400).send("Webhook not configured");const digest=crypto.createHmac("sha256",secret).update(req.rawBody||Buffer.from(JSON.stringify(req.body))).digest("hex"),a=Buffer.from(digest),b=Buffer.from(String(sig));if(a.length!==b.length||!crypto.timingSafeEqual(a,b))return res.status(400).send("Invalid signature");try{const ev=req.body;if(ev.event==="payment.captured"){const pe=ev.payload?.payment?.entity,p=db.prepare("SELECT * FROM payments WHERE provider_reference=?").get(pe?.order_id);if(p){db.prepare("UPDATE payments SET status='paid' WHERE id=?").run(p.id);db.prepare("INSERT OR IGNORE INTO enrollments(user_id,course_id) VALUES(?,?)").run(p.user_id,p.course_id);}}res.json({received:true});}catch{res.status(400).send("Invalid payload");}});
// Judge0 CE compiler proxy. Configure a trusted Judge0 endpoint; credentials never reach browsers.
const compilerLimiter=rateLimit({windowMs:60*1000,limit:8,standardHeaders:"draft-7",legacyHeaders:false});
app.post("/api/compiler/run",compilerLimiter,async(req,res)=>{const lang=String(req.body?.language||""),src=String(req.body?.source||""),stdin=String(req.body?.stdin||""),ids={cpp:54,c:50,python:71,javascript:63,java:62};if(!ids[lang])return res.status(400).json({error:"Unsupported language."});if(!src.trim()||src.length>20000||stdin.length>5000)return res.status(400).json({error:"Invalid source or input size."});const judgeUrl=process.env.JUDGE0_URL||"https://ce.judge0.com";try{const h={"Content-Type":"application/json"};if(process.env.JUDGE0_API_KEY)h["X-RapidAPI-Key"]=process.env.JUDGE0_API_KEY;if(process.env.JUDGE0_HOST)h["X-RapidAPI-Host"]=process.env.JUDGE0_HOST;const u=judgeUrl.replace(/\/$/,"");let r=await fetch(`${u}/submissions?base64_encoded=false&wait=true`,{method:"POST",headers:h,body:JSON.stringify({language_id:ids[lang],source_code:src,stdin,cpu_time_limit:3,wall_time_limit:5,memory_limit:128000})});let d=await r.json();if(r.status===201&&d.token){for(let i=0;i<15;i++){await new Promise(x=>setTimeout(x,600));r=await fetch(`${u}/submissions/${d.token}?base64_encoded=false`,{headers:h});d=await r.json();if(d.status?.id>=3)break;}}res.json({stdout:String(d.stdout||"").slice(0,12000),stderr:String(d.stderr||"").slice(0,12000),compile_output:String(d.compile_output||"").slice(0,12000),status:d.status?.description||"Unknown",time:d.time,memory:d.memory});}catch(e){res.status(502).json({error:"Compiler provider unavailable."});}});

function adminOnly(req,res,next){if(req.user?.role!=="admin")return res.status(403).json({error:"Admin access required."});next();}
app.get("/api/staff/users",auth,adminOnly,(_q,res)=>res.json({users:db.prepare("SELECT id,name,email,role,created_at FROM users ORDER BY id DESC LIMIT 300").all()}));
app.patch("/api/staff/users/:id/role",auth,adminOnly,(req,res)=>{const role=String(req.body?.role||"");if(!["student","teacher","admin"].includes(role))return res.status(400).json({error:"Invalid role."});const id=Number(req.params.id);if(id===req.user.sub&&role!=="admin")return res.status(400).json({error:"Cannot remove your own admin role."});const r=db.prepare("UPDATE users SET role=? WHERE id=?").run(role,id);if(!r.changes)return res.status(404).json({error:"User not found."});res.json({ok:true});});
app.post("/api/staff/courses",auth,adminOnly,(req,res)=>{const b=req.body||{},title=String(b.title||"").trim();if(!title)return res.status(400).json({error:"Course title required."});const slug=String(b.slug||title).toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"").slice(0,100);try{const r=db.prepare("INSERT INTO courses(slug,title,category,level,description,lessons,price_paise) VALUES(?,?,?,?,?,?,?)").run(slug,title,b.category||"Programming",b.level||"Beginner",b.description||"",Math.max(0,Number(b.lessons)||0),Math.round(Math.max(0,Number(b.priceRupees)||0)*100));res.status(201).json({id:r.lastInsertRowid});}catch{res.status(409).json({error:"Duplicate course slug or invalid course."});}});
app.patch("/api/staff/courses/:id",auth,adminOnly,(req,res)=>{const id=Number(req.params.id),c=db.prepare("SELECT * FROM courses WHERE id=?").get(id);if(!c)return res.status(404).json({error:"Course not found."});const b=req.body||{};db.prepare("UPDATE courses SET title=?,category=?,level=?,description=?,lessons=?,price_paise=? WHERE id=?").run(b.title??c.title,b.category??c.category,b.level??c.level,b.description??c.description,Math.max(0,Number(b.lessons??c.lessons)),Math.round(Math.max(0,Number(b.priceRupees??c.price_paise/100))*100),id);res.json({ok:true});});
app.delete("/api/staff/courses/:id",auth,adminOnly,(req,res)=>{const r=db.prepare("DELETE FROM courses WHERE id=?").run(Number(req.params.id));if(!r.changes)return res.status(404).json({error:"Course not found."});res.json({ok:true});});
app.post("/api/staff/courses/:id/lessons",auth,staffOnly,(req,res)=>{const id=Number(req.params.id),title=String(req.body?.title||"").trim();if(!db.prepare("SELECT id FROM courses WHERE id=?").get(id))return res.status(404).json({error:"Course not found."});if(!title)return res.status(400).json({error:"Lesson title required."});const r=db.prepare("INSERT INTO lessons(course_id,title,video_url,notes,position) VALUES(?,?,?,?,?)").run(id,title,String(req.body?.videoUrl||""),String(req.body?.notes||""),Number(req.body?.position)||0);res.status(201).json({id:r.lastInsertRowid});});
app.get("/api/courses/:id/lessons",(req,res)=>{const courseId=Number(req.params.id);let lessons;if(req.cookies.cg_session){try{const u=jwt.verify(req.cookies.cg_session,JWT_SECRET);lessons=db.prepare(`SELECT l.id,l.title,l.video_url,l.notes,l.position,CASE WHEN lc.id IS NULL THEN 0 ELSE 1 END AS completed FROM lessons l LEFT JOIN lesson_completions lc ON lc.lesson_id=l.id AND lc.user_id=? WHERE l.course_id=? ORDER BY l.position,l.id`).all(u.sub,courseId)}catch{lessons=null}}if(!lessons)lessons=db.prepare("SELECT id,title,video_url,notes,position,0 AS completed FROM lessons WHERE course_id=? ORDER BY position,id").all(courseId);res.json({lessons})});
app.get("/api/admin/overview", auth, (req,res)=>{
 if(req.user.role!=="admin")return res.status(403).json({error:"Admin access required."});
 res.json({users:db.prepare("SELECT COUNT(*) AS n FROM users").get().n,courses:db.prepare("SELECT COUNT(*) AS n FROM courses").get().n,enrollments:db.prepare("SELECT COUNT(*) AS n FROM enrollments").get().n,attempts:db.prepare("SELECT COUNT(*) AS n FROM quiz_attempts").get().n});
});
app.post("/api/chat", chatLimiter, async (req,res)=>{
 const message=String(req.body?.message||"").trim();
 if(!message || message.length>2000) return res.status(400).json({error:"Message must be 1–2000 characters."});
 const history=Array.isArray(req.body?.history)?req.body.history.slice(-8).map(m=>({role:m.role==="assistant"?"assistant":"user",content:String(m.content||"").slice(0,1500)})):[];
 db.prepare("INSERT INTO chat_messages(user_id,role,content) VALUES(?,?,?)").run(req.user?.sub||null,"user",message);
 let answer;
 if(process.env.OPENAI_API_KEY) {
  try {
   const response=await fetch("https://api.openai.com/v1/chat/completions",{
    method:"POST",headers:{"Authorization":`Bearer ${process.env.OPENAI_API_KEY}`,"Content-Type":"application/json"},
    body:JSON.stringify({model:process.env.OPENAI_MODEL||"gpt-4.1-mini",temperature:0.4,max_tokens:650,
     messages:[{role:"system",content:"You are the Coding Gyan learning assistant. Teach programming, development, computer science and AI clearly. Use beginner-friendly explanations, examples and Hinglish when the learner writes in Hinglish. Do not claim to access course records unless supplied."},...history,{role:"user",content:message}]})
   });
   const data=await response.json();
   if(!response.ok) throw new Error(data.error?.message||"AI provider error");
   answer=data.choices?.[0]?.message?.content||"I couldn't generate a response. Please try again.";
  } catch(e) { console.error("Chat provider error:",e.message); return res.status(502).json({error:"AI assistant is temporarily unavailable. Please try again shortly."}); }
 } else {
  answer="Namaste! Main Coding Gyan learning assistant hoon. Main C/C++, Python, DSA, web development aur AI mein help kar sakta hoon. AI replies enable karne ke liye server ki .env file mein OPENAI_API_KEY set karein. Abhi apna question poochhein—main basic guidance de sakta hoon.";
 }
 db.prepare("INSERT INTO chat_messages(user_id,role,content) VALUES(?,?,?)").run(req.user?.sub||null,"assistant",answer);
 res.json({answer});
});
app.use("/api",(req,res)=>res.status(404).json({error:"API route not found."}));
app.listen(PORT,()=>console.log(`Coding Gyan running at http://localhost:${PORT}`));
