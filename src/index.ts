import { Hono } from "hono";

type Env = {
  DB: D1Database;
  PHOTOS: R2Bucket;
  ASSETS: Fetcher;
  ADMIN_SETUP_SECRET?: string;
  PII_ENCRYPTION_KEY?: string;
  TURNSTILE_SECRET_KEY?: string;
  TURNSTILE_SITE_KEY?: string;
};

type Admin = { id: string; email: string };
const app = new Hono<{ Bindings: Env }>();
const SESSION_COOKIE = "mgcm_admin_session";
const SESSION_DAYS = 7;

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}
function randomToken(): string {
  return bytesToHex(crypto.getRandomValues(new Uint8Array(32)));
}
async function sha256(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return bytesToHex(new Uint8Array(digest));
}
async function passwordHash(password: string, saltHex?: string): Promise<string> {
  const stage = "initialization";
  try {
    const salt = saltHex ?? bytesToHex(crypto.getRandomValues(new Uint8Array(16)));
    const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
    const bits = await crypto.subtle.deriveBits({
      name: "PBKDF2",
      hash: "SHA-256",
      salt: Uint8Array.from(salt.match(/.{2}/g)!.map((v) => parseInt(v, 16))),
      iterations: 100000
    }, key, 256);
    return `${salt}:${bytesToHex(new Uint8Array(bits))}`;
  } catch (error) {
    const detail = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
    console.error("Falha na geração do hash da senha:", detail);
    throw new Error(`passwordHash failed: ${detail}`);
  }
}
async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [salt, expected] = stored.split(":");
  if (!salt || !expected) return false;
  const actual = await passwordHash(password, salt);
  return actual.split(":")[1] === expected;
}
function cookie(token: string, maxAge: number): string {
  return `${SESSION_COOKIE}=${token}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=${maxAge}`;
}
function readCookie(header: string | null): string | null {
  const part = header?.split(";").map((v) => v.trim()).find((v) => v.startsWith(SESSION_COOKIE + "="));
  return part ? decodeURIComponent(part.slice(SESSION_COOKIE.length + 1)) : null;
}
async function currentAdmin(c: any): Promise<Admin | null> {
  const token = readCookie(c.req.header("Cookie") ?? null);
  if (!token) return null;
  const row = await c.env.DB.prepare(
    "SELECT a.id, a.email FROM mgcm_sessions s JOIN mgcm_admins a ON a.id=s.admin_id WHERE s.id_hash=? AND s.expires_at > ?"
  ).bind(await sha256(token), new Date().toISOString()).first<Admin>();
  return row ?? null;
}
async function encryptPayload(secret: string, value: unknown): Promise<string> {
  const rawKey = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(secret));
  const key = await crypto.subtle.importKey("raw", rawKey, "AES-GCM", false, ["encrypt"]);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(JSON.stringify(value)));
  return `${bytesToHex(iv)}:${bytesToHex(new Uint8Array(encrypted))}`;
}
async function decryptPayload(secret: string, payload: string): Promise<unknown> {
  const [ivHex, dataHex] = payload.split(":");
  const fromHex = (v: string) => Uint8Array.from(v.match(/.{2}/g) ?? [], (b) => parseInt(b, 16));
  const rawKey = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(secret));
  const key = await crypto.subtle.importKey("raw", rawKey, "AES-GCM", false, ["decrypt"]);
  const clear = await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromHex(ivHex) }, key, fromHex(dataHex));
  return JSON.parse(new TextDecoder().decode(clear));
}
function validEmail(v: unknown): v is string {
  return typeof v === "string" && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) && v.length <= 254;
}
function validText(v: unknown, min: number, max: number): v is string {
  return typeof v === "string" && v.trim().length >= min && v.trim().length <= max;
}
function sameOrigin(request: Request): boolean {
  const origin = request.headers.get("Origin");
  return !!origin && origin === new URL(request.url).origin;
}

app.get("/api/health", async (c) => {
  try {
    await c.env.DB.prepare("SELECT 1").first();
    return c.json({ status: "ok", service: "mgcm-fotografia-novo", bindings: { database: "connected", storage: c.env.PHOTOS ? "bound" : "missing" } });
  } catch {
    return c.json({ status: "degraded", service: "mgcm-fotografia-novo", bindings: { database: "unavailable", storage: c.env.PHOTOS ? "bound" : "missing" } }, 503);
  }
});

app.post("/api/admin/bootstrap", async (c) => {
  if (!sameOrigin(c.req.raw)) return c.json({ error: "Origem não autorizada." }, 403);
  if (!c.env.ADMIN_SETUP_SECRET) return c.json({ error: "Configuração inicial indisponível." }, 503);
  const body = await c.req.json<{ setupSecret?: string; email?: string; password?: string }>().catch(() => ({}));
  if (body.setupSecret !== c.env.ADMIN_SETUP_SECRET) return c.json({ error: "Não foi possível concluir o cadastro." }, 403);
  if (!validEmail(body.email) || !validText(body.password, 12, 200)) return c.json({ error: "Informe um e-mail válido e uma senha com pelo menos 12 caracteres." }, 400);
  const count = await c.env.DB.prepare("SELECT COUNT(*) AS total FROM mgcm_admins").first<{ total: number }>();
  if ((count?.total ?? 0) > 0) return c.json({ error: "O administrador inicial já foi criado." }, 409);
  const id = crypto.randomUUID();
  try {
    await c.env.DB.prepare("INSERT INTO mgcm_admins (id,email,password_hash) VALUES (?,?,?)").bind(id, body.email.trim().toLowerCase(), await passwordHash(body.password)).run();
    return c.json({ ok: true, message: "Administrador inicial criado. Entre pela tela de acesso." }, 201);
  } catch (error) {
    console.error("Falha ao criar administrador inicial:", error);
    return c.json({ error: "Não foi possível criar o administrador. Consulte os logs do Worker para identificar a causa." }, 400);
  }
});

app.post("/api/admin/login", async (c) => {
  if (!sameOrigin(c.req.raw)) return c.json({ error: "Origem não autorizada." }, 403);
  const body = await c.req.json<{ email?: string; password?: string }>().catch(() => ({}));
  if (!validEmail(body.email) || !validText(body.password, 1, 200)) return c.json({ error: "E-mail ou senha inválidos." }, 400);
  const admin = await c.env.DB.prepare("SELECT id,email,password_hash FROM mgcm_admins WHERE email=?").bind(body.email.trim().toLowerCase()).first<{ id: string; email: string; password_hash: string }>();
  if (!admin || !(await verifyPassword(body.password, admin.password_hash))) return c.json({ error: "E-mail ou senha inválidos." }, 401);
  const token = randomToken();
  const expires = new Date(Date.now() + SESSION_DAYS * 86400000).toISOString();
  await c.env.DB.prepare("INSERT INTO mgcm_sessions (id_hash,admin_id,expires_at) VALUES (?,?,?)").bind(await sha256(token), admin.id, expires).run();
  return new Response(JSON.stringify({ ok: true, email: admin.email }), { headers: { "content-type": "application/json; charset=utf-8", "set-cookie": cookie(token, SESSION_DAYS * 86400), "cache-control": "no-store" } });
});

app.post("/api/admin/logout", async (c) => {
  if (!sameOrigin(c.req.raw)) return c.json({ error: "Origem não autorizada." }, 403);
  const token = readCookie(c.req.header("Cookie") ?? null);
  if (token) await c.env.DB.prepare("DELETE FROM mgcm_sessions WHERE id_hash=?").bind(await sha256(token)).run();
  return new Response(JSON.stringify({ ok: true }), { headers: { "content-type": "application/json", "set-cookie": cookie("", 0), "cache-control": "no-store" } });
});

app.get("/api/admin/me", async (c) => {
  const admin = await currentAdmin(c);
  return admin ? c.json({ authenticated: true, email: admin.email }, 200, { "cache-control": "no-store" }) : c.json({ authenticated: false }, 401, { "cache-control": "no-store" });
});

app.get("/api/public-config", (c) => c.json({ turnstileSiteKey: c.env.TURNSTILE_SITE_KEY ?? null }));

app.post("/api/photographer-applications", async (c) => {
  if (!sameOrigin(c.req.raw)) return c.json({ error: "Origem não autorizada." }, 403);
  if (!c.env.PII_ENCRYPTION_KEY) return c.json({ error: "Cadastro temporariamente indisponível." }, 503);
  const body = await c.req.json<Record<string, unknown>>().catch(() => ({}));
  if (body.website) return c.json({ error: "Não foi possível receber o cadastro." }, 400);
  const equipment = Array.isArray(body.equipment)
    ? body.equipment.filter((v): v is string => typeof v === "string" && v.trim().length > 0 && v.length <= 120).slice(0, 30).join(", ")
    : typeof body.equipment === "string" ? body.equipment.trim() : "";
  if (!validText(body.fullName, 3, 160) || !validText(body.phone, 8, 30) || !validText(equipment, 3, 2000) || !["Sim", "Não"].includes(String(body.hasSoftbox))) {
    return c.json({ error: "Informe seu nome, telefone e equipamentos para continuar." }, 400);
  }
  const id = crypto.randomUUID();
  const payload = { fullName: body.fullName.trim(), phone: body.phone.trim(), equipment, hasSoftbox: body.hasSoftbox };
  try {
    const encrypted = await encryptPayload(c.env.PII_ENCRYPTION_KEY, payload);
    await c.env.DB.prepare("INSERT INTO mgcm_photographer_applications (id,encrypted_payload,encryption_key_version) VALUES (?,?,?)").bind(id, encrypted, "v1").run();
    return c.json({ ok: true, message: "Cadastro recebido com sucesso." }, 201);
  } catch {
    return c.json({ error: "Não foi possível receber o cadastro agora." }, 500);
  }
});

app.get("/api/admin/photographer-applications", async (c) => {
  const admin = await currentAdmin(c);
  if (!admin) return c.json({ error: "Acesso não autorizado." }, 401);
  if (!c.env.PII_ENCRYPTION_KEY) return c.json({ error: "Chave de proteção não configurada." }, 503);
  const rows = await c.env.DB.prepare("SELECT id,encrypted_payload,status,created_at FROM mgcm_photographer_applications ORDER BY created_at DESC LIMIT 200").all<{ id: string; encrypted_payload: string; status: string; created_at: string }>();
  const results = [];
  for (const row of rows.results ?? []) {
    try {
      results.push({ id: row.id, status: row.status, createdAt: row.created_at, ...await decryptPayload(c.env.PII_ENCRYPTION_KEY, row.encrypted_payload) as object });
    } catch {
      results.push({ id: row.id, status: row.status, createdAt: row.created_at, dataUnavailable: true });
    }
  }
  return c.json({ applications: results }, 200, { "cache-control": "no-store" });
});

app.put("/api/admin/photographer-applications/:id", async (c) => {
  if (!sameOrigin(c.req.raw)) return c.json({ error: "Origem não autorizada." }, 403);
  const admin = await currentAdmin(c);
  if (!admin) return c.json({ error: "Acesso não autorizado." }, 401);
  if (!c.env.PII_ENCRYPTION_KEY) return c.json({ error: "Chave de proteção não configurada." }, 503);
  const body = await c.req.json<Record<string, unknown>>().catch(() => ({}));
  const equipment = typeof body.equipment === "string" ? body.equipment.trim() : "";
  if (!validText(body.fullName, 3, 160) || !validText(body.phone, 8, 30) || !validText(equipment, 3, 2000) || !["Sim", "Não"].includes(String(body.hasSoftbox))) {
    return c.json({ error: "Confira nome, telefone, equipamentos e iluminação." }, 400);
  }
  const id = c.req.param("id");
  const existing = await c.env.DB.prepare("SELECT id FROM mgcm_photographer_applications WHERE id=?").bind(id).first<{ id: string }>();
  if (!existing) return c.json({ error: "Cadastro não encontrado." }, 404);
  const encrypted = await encryptPayload(c.env.PII_ENCRYPTION_KEY, {
    fullName: String(body.fullName).trim(), phone: String(body.phone).trim(), equipment, hasSoftbox: String(body.hasSoftbox)
  });
  await c.env.DB.prepare("UPDATE mgcm_photographer_applications SET encrypted_payload=?,encryption_key_version=? WHERE id=?").bind(encrypted, "v1", id).run();
  return c.json({ ok: true, message: "Cadastro atualizado com sucesso." });
});

app.delete("/api/admin/photographer-applications/:id", async (c) => {
  if (!sameOrigin(c.req.raw)) return c.json({ error: "Origem não autorizada." }, 403);
  const admin = await currentAdmin(c);
  if (!admin) return c.json({ error: "Acesso não autorizado." }, 401);
  await c.env.DB.prepare("DELETE FROM mgcm_photographer_applications WHERE id=?").bind(c.req.param("id")).run();
  return c.json({ ok: true });
});


const DEFAULT_SITE_CONTENT = {
  menu: [
    { label: "HOME", url: "/#inicio", visible: true },
    { label: "QUEM SOMOS", url: "/#sobre", visible: true },
    { label: "PORTFÓLIO", url: "/#portfolio", visible: true },
    { label: "ÁLBUNS", url: "/#area-cliente", visible: true },
    { label: "EVENTOS", url: "/eventos.html", visible: true },
    { label: "CONTATO", url: "/contato.html", visible: true }
  ],
  backgroundImage: "",
  portfolioImages: {} as Record<string, string>,
  instagramUrl: "https://www.instagram.com/mgcm.fotografia/",
  googleReviewsUrl: "https://maps.app.goo.gl/aRQcpTVLqrnnjAFT9"
};
async function readSiteContent(db: D1Database) {
  const row = await db.prepare("SELECT content_json FROM mgcm_site_settings WHERE id=1").first<{content_json:string}>();
  if (!row) return DEFAULT_SITE_CONTENT;
  try {
    const content = { ...DEFAULT_SITE_CONTENT, ...JSON.parse(row.content_json) };
    if (Array.isArray(content.menu)) {
      const menuOrder = ["HOME", "QUEM SOMOS", "PORTFÓLIO", "ÁLBUNS", "EVENTOS", "CONTATO"];
      content.menu = content.menu
        .filter((item: any) => String(item?.label || "").trim().toUpperCase() !== "ESTÚDIO")
        .map((item: any) => {
          const label = String(item?.label || "").trim().toUpperCase();
          if (label === "EVENTOS") return { ...item, url: "/eventos.html" };
          if (label === "CONTATO") return { ...item, url: "/contato.html" };
          return item;
        })
        .sort((a: any, b: any) => {
          const ai = menuOrder.indexOf(String(a?.label || "").trim().toUpperCase());
          const bi = menuOrder.indexOf(String(b?.label || "").trim().toUpperCase());
          if (ai < 0 && bi < 0) return 0;
          if (ai < 0) return 1;
          if (bi < 0) return -1;
          return ai - bi;
        });
    }
    return content;
  } catch { return DEFAULT_SITE_CONTENT; }
}
async function writeSiteContent(db: D1Database, content: unknown) {
  await db.prepare("INSERT INTO mgcm_site_settings (id,content_json,updated_at) VALUES (1,?,CURRENT_TIMESTAMP) ON CONFLICT(id) DO UPDATE SET content_json=excluded.content_json,updated_at=CURRENT_TIMESTAMP")
    .bind(JSON.stringify(content)).run();
}
app.get("/api/site-content", async (c) => {
  try { return c.json(await readSiteContent(c.env.DB), 200, { "cache-control": "no-store" }); }
  catch { return c.json(DEFAULT_SITE_CONTENT, 200, { "cache-control": "no-store" }); }
});
app.get("/media/:key", async (c) => {
  const key = c.req.param("key");
  if (!/^site-[a-f0-9-]+\.(jpg|png|webp)$/.test(key)) return c.notFound();
  const object = await c.env.PHOTOS.get(key);
  if (!object) return c.notFound();
  return new Response(object.body, { headers: { "content-type": object.httpMetadata?.contentType || "application/octet-stream", "cache-control": "public, max-age=31536000, immutable", "x-content-type-options": "nosniff" } });
});
app.put("/api/admin/site-content", async (c) => {
  if (!sameOrigin(c.req.raw)) return c.json({ error: "Origem não autorizada." }, 403);
  if (!(await currentAdmin(c))) return c.json({ error: "Acesso não autorizado." }, 401);
  const body = await c.req.json<Record<string, unknown>>().catch(() => ({}));
  const instagramUrl = typeof body.instagramUrl === "string" ? body.instagramUrl.trim() : "";
  const googleReviewsUrl = typeof body.googleReviewsUrl === "string" ? body.googleReviewsUrl.trim() : "";
  const safeUrl = (value: string) => { try { return new URL(value).protocol === "https:"; } catch { return false; } };
  if (!safeUrl(instagramUrl) || !safeUrl(googleReviewsUrl)) return c.json({ error: "Informe links válidos começando com https://." }, 400);
  const current = await readSiteContent(c.env.DB);
  const menuInput = Array.isArray(body.menu) ? body.menu : undefined;
  if (menuInput && (menuInput.length > 20 || menuInput.some((item: any) =>
    !item || typeof item.label !== "string" || item.label.trim().length < 1 || item.label.trim().length > 40 ||
    typeof item.url !== "string" || item.url.length > 500 ||
    !(item.url.startsWith("/") || (() => { try { return new URL(item.url).protocol === "https:"; } catch { return false; } })()) ||
    typeof item.visible !== "boolean"
  ))) return c.json({ error: "Confira os nomes, links e a visibilidade dos itens do menu." }, 400);
  const content = { ...current, instagramUrl, googleReviewsUrl, ...(menuInput ? { menu: menuInput.map((item: any) => ({ label: item.label.trim(), url: item.url.trim(), visible: item.visible })) } : {}) };
  await writeSiteContent(c.env.DB, content);
  return c.json({ ok: true, content });
});
app.post("/api/admin/site-images", async (c) => {
  if (!sameOrigin(c.req.raw)) return c.json({ error: "Origem não autorizada." }, 403);
  if (!(await currentAdmin(c))) return c.json({ error: "Acesso não autorizado." }, 401);
  const form = await c.req.formData();
  const file = form.get("image");
  const slot = form.get("slot");
  const allowedSlots = ["background", "feminino", "aniversario", "casamento", "formatura", "colacao", "corporativo"];
  if (!(file instanceof File) || !allowedSlots.includes(String(slot))) return c.json({ error: "Selecione uma imagem e uma área válida." }, 400);
  const types: Record<string,string> = { "image/jpeg":"jpg", "image/png":"png", "image/webp":"webp" };
  const ext = types[file.type];
  if (!ext || file.size < 1 || file.size > 8 * 1024 * 1024) return c.json({ error: "Use JPG, PNG ou WebP com até 8 MB." }, 400);
  const key = "site-" + crypto.randomUUID() + "." + ext;
  await c.env.PHOTOS.put(key, file.stream(), { httpMetadata: { contentType: file.type } });
  const content = await readSiteContent(c.env.DB);
  const url = "/media/" + key;
  if (slot === "background") content.backgroundImage = url;
  else content.portfolioImages = { ...(content.portfolioImages || {}), [String(slot)]: url };
  await writeSiteContent(c.env.DB, content);
  return c.json({ ok: true, url, slot });
});


function makeAlbumSlug(value:string){
 return value.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"").slice(0,120)||"album";
}
app.get("/api/admin/albums",async c=>{
 if(!(await currentAdmin(c)))return c.json({error:"Acesso não autorizado."},401);
 const rows=await c.env.DB.prepare("SELECT a.id,a.title,a.slug,a.is_published,a.created_at,a.drive_folder_url,COUNT(p.id) AS photo_count FROM mgcm_albums a LEFT JOIN mgcm_photos p ON p.album_id=a.id GROUP BY a.id ORDER BY a.created_at DESC").all<{id:string;title:string;slug:string;is_published:number;created_at:string;photo_count:number;drive_folder_url:string|null}>();
 return c.json({albums:(rows.results??[]).map(a=>({id:a.id,title:a.title,slug:a.slug,isPublished:a.is_published===1,createdAt:a.created_at,photoCount:a.photo_count,driveFolderUrl:a.drive_folder_url??""}))},200,{"cache-control":"no-store"});
});
app.post("/api/admin/albums",async c=>{
 if(!sameOrigin(c.req.raw))return c.json({error:"Origem não autorizada."},403);
 if(!(await currentAdmin(c)))return c.json({error:"Acesso não autorizado."},401);
 const body=await c.req.json<{title?:string;password?:string}>().catch(()=>({}));
 if(!validText(body.title,2,160)||!validText(body.password,6,200))return c.json({error:"Informe o nome do álbum e uma senha com pelo menos 6 caracteres."},400);
 const id=crypto.randomUUID();const base=makeAlbumSlug(body.title.trim());const slug=base+"-"+id.slice(0,8);
 try{
  await c.env.DB.prepare("INSERT INTO mgcm_albums (id,slug,title,password_hash,is_published) VALUES (?,?,?,?,1)")
   .bind(id,slug,body.title.trim(),await passwordHash(body.password)).run();
  return c.json({ok:true,album:{id,title:body.title.trim(),slug,isPublished:true}},201);
 }catch{return c.json({error:"Não foi possível criar o álbum. Tente novamente."},500)}
});
app.put("/api/admin/albums/:id/drive-link",async c=>{
 if(!sameOrigin(c.req.raw))return c.json({error:"Origem não autorizada."},403);
 if(!(await currentAdmin(c)))return c.json({error:"Acesso não autorizado."},401);
 const body=await c.req.json<{url?:string}>().catch(()=>({}));
 const url=typeof body.url==="string"?body.url.trim():"";
 if(url){
  try{
   const parsed=new URL(url);
   if(parsed.protocol!=="https:"||parsed.hostname!=="drive.google.com"||!/^\/drive\/folders\/[A-Za-z0-9_-]+/.test(parsed.pathname))throw new Error("invalid");
  }catch{return c.json({error:"Cole um link válido de uma pasta do Google Drive."},400);}
 }
 const result=await c.env.DB.prepare("UPDATE mgcm_albums SET drive_folder_url=? WHERE id=?").bind(url||null,c.req.param("id")).run();
 if(!result.meta.changes)return c.json({error:"Álbum não encontrado."},404);
 return c.json({ok:true,message:url?"Link do Google Drive salvo.":"Link do Google Drive removido."});
});
app.get("/api/admin/albums/:id/photos",async c=>{
 if(!(await currentAdmin(c)))return c.json({error:"Acesso não autorizado."},401);
 const albumId=c.req.param("id");
 const album=await c.env.DB.prepare("SELECT id FROM mgcm_albums WHERE id=?").bind(albumId).first<{id:string}>();
 if(!album)return c.json({error:"Álbum não encontrado."},404);
 const rows=await c.env.DB.prepare("SELECT id,original_name,size_bytes,created_at,crc32 FROM mgcm_photos WHERE album_id=? ORDER BY created_at ASC")
  .bind(albumId).all<{id:string;original_name:string;size_bytes:number;created_at:string;crc32:string|null}>();
 return c.json({photos:(rows.results??[]).map(p=>({id:p.id,name:p.original_name,sizeBytes:p.size_bytes,createdAt:p.created_at,crcReady:Boolean(p.crc32)}))},200,{"cache-control":"no-store"});
});
app.get("/api/admin/albums/:id/photos/:photoId/original",async c=>{
 if(!(await currentAdmin(c)))return c.json({error:"Acesso não autorizado."},401);
 const row=await c.env.DB.prepare("SELECT original_key,mime_type,original_name FROM mgcm_photos WHERE id=? AND album_id=?")
  .bind(c.req.param("photoId"),c.req.param("id")).first<{original_key:string;mime_type:string;original_name:string}>();
 if(!row)return c.notFound();
 const object=await c.env.PHOTOS.get(row.original_key);
 if(!object)return c.notFound();
 return new Response(object.body,{headers:{"content-type":row.mime_type,"content-disposition":"inline","cache-control":"private, no-store","x-content-type-options":"nosniff"}});
});
app.post("/api/admin/albums/:id/photos/crc",async c=>{
 if(!sameOrigin(c.req.raw))return c.json({error:"Origem não autorizada."},403);
 if(!(await currentAdmin(c)))return c.json({error:"Acesso não autorizado."},401);
 const body=await c.req.json<{items?:unknown}>().catch(()=>({}));
 if(!Array.isArray(body.items)||body.items.length<1||body.items.length>50)return c.json({error:"Lote de verificações inválido."},400);
 const statements=[];
 for(const item of body.items){
  if(!item||typeof item!=="object"||typeof (item as any).id!=="string"||typeof (item as any).crc32!=="string"||! /^[0-9a-f]{8}$/i.test((item as any).crc32))return c.json({error:"Código de verificação inválido."},400);
  statements.push(c.env.DB.prepare("UPDATE mgcm_photos SET crc32=? WHERE id=? AND album_id=?").bind((item as any).crc32.toLowerCase(),(item as any).id,c.req.param("id")));
 }
 await c.env.DB.batch(statements);
 return c.json({ok:true,updated:statements.length});
});
app.get("/api/admin/albums/:id/photos/:photoId/preview",async c=>{
 if(!(await currentAdmin(c)))return c.json({error:"Acesso não autorizado."},401);
 const row=await c.env.DB.prepare("SELECT thumbnail_key,original_key,mime_type FROM mgcm_photos WHERE id=? AND album_id=?")
  .bind(c.req.param("photoId"),c.req.param("id")).first<{thumbnail_key:string|null;original_key:string;mime_type:string}>();
 if(!row)return c.notFound();
 const useThumbnail=Boolean(row.thumbnail_key);
 const object=await c.env.PHOTOS.get(useThumbnail?row.thumbnail_key!:row.original_key);
 if(!object)return c.notFound();
 return new Response(object.body,{headers:{"content-type":useThumbnail?"image/webp":row.mime_type,"cache-control":"private, max-age=3600","x-content-type-options":"nosniff"}});
});
app.post("/api/admin/albums/:id/photos",async c=>{
 if(!sameOrigin(c.req.raw))return c.json({error:"Origem não autorizada."},403);
 if(!(await currentAdmin(c)))return c.json({error:"Acesso não autorizado."},401);
 const album=await c.env.DB.prepare("SELECT id FROM mgcm_albums WHERE id=?").bind(c.req.param("id")).first<{id:string}>();
 if(!album)return c.json({error:"Álbum não encontrado."},404);
 const form=await c.req.formData();const file=form.get("photo");
 if(!(file instanceof File))return c.json({error:"Selecione uma foto."},400);
 const extensions:Record<string,string>={"image/jpeg":"jpg","image/png":"png","image/webp":"webp"};
 const ext=extensions[file.type];
 if(!ext||file.size<1||file.size>25*1024*1024)return c.json({error:"Use JPG, PNG ou WebP com até 25 MB por foto."},400);
 const thumbnail=form.get("thumbnail");
 if(!(thumbnail instanceof File)||thumbnail.type!=="image/webp"||thumbnail.size<1||thumbnail.size>500*1024)
  return c.json({error:"Não foi possível preparar a miniatura. Tente selecionar a foto novamente."},400);
 const crc32=String(form.get("crc32")||"");
 if(!/^[0-9a-f]{8}$/i.test(crc32))return c.json({error:"Não foi possível validar a foto para o ZIP. Selecione-a novamente."},400);
 const id=crypto.randomUUID();const key="albums/"+album.id+"/"+id+"."+ext;const thumbKey="albums/"+album.id+"/thumbs/"+id+".webp";
 try{
  await c.env.PHOTOS.put(key,file.stream(),{httpMetadata:{contentType:file.type}});
  await c.env.PHOTOS.put(thumbKey,thumbnail.stream(),{httpMetadata:{contentType:"image/webp"}});
  await c.env.DB.prepare("INSERT INTO mgcm_photos (id,album_id,original_key,thumbnail_key,original_name,mime_type,size_bytes,crc32) VALUES (?,?,?,?,?,?,?,?)")
   .bind(id,album.id,key,thumbKey,file.name.slice(0,255),file.type,file.size,crc32.toLowerCase()).run();
  return c.json({ok:true,photo:{id,name:file.name}},201);
 }catch{
  await c.env.PHOTOS.delete(key).catch(()=>{});await c.env.PHOTOS.delete(thumbKey).catch(()=>{});
  return c.json({error:"Falha ao armazenar esta foto. Tente enviá-la novamente."},500);
 }
});
app.delete("/api/admin/albums/:id/photos/:photoId",async c=>{
 if(!sameOrigin(c.req.raw))return c.json({error:"Origem não autorizada."},403);
 if(!(await currentAdmin(c)))return c.json({error:"Acesso não autorizado."},401);
 const photo=await c.env.DB.prepare("SELECT original_key,thumbnail_key FROM mgcm_photos WHERE id=? AND album_id=?")
  .bind(c.req.param("photoId"),c.req.param("id")).first<{original_key:string;thumbnail_key:string|null}>();
 if(!photo)return c.notFound();
 await c.env.PHOTOS.delete(photo.original_key);
 if(photo.thumbnail_key)await c.env.PHOTOS.delete(photo.thumbnail_key);
 await c.env.DB.prepare("DELETE FROM mgcm_photos WHERE id=? AND album_id=?").bind(c.req.param("photoId"),c.req.param("id")).run();
 return c.json({ok:true});
});
app.delete("/api/admin/albums/:id",async c=>{
 if(!sameOrigin(c.req.raw))return c.json({error:"Origem não autorizada."},403);
 if(!(await currentAdmin(c)))return c.json({error:"Acesso não autorizado."},401);
 const id=c.req.param("id");
 const rows=await c.env.DB.prepare("SELECT original_key,thumbnail_key FROM mgcm_photos WHERE album_id=?").bind(id).all<{original_key:string;thumbnail_key:string|null}>();
 if(!rows.results?.length){
  const exists=await c.env.DB.prepare("SELECT id FROM mgcm_albums WHERE id=?").bind(id).first();
  if(!exists)return c.notFound();
 }
 for(const p of rows.results??[]){await c.env.PHOTOS.delete(p.original_key);if(p.thumbnail_key)await c.env.PHOTOS.delete(p.thumbnail_key);}
 await c.env.DB.prepare("DELETE FROM mgcm_albums WHERE id=?").bind(id).run();
 return c.json({ok:true});
});


function zipU16(value: number): Uint8Array {
  const b = new Uint8Array(2); new DataView(b.buffer).setUint16(0, value, true); return b;
}
function zipU32(value: number): Uint8Array {
  const b = new Uint8Array(4); new DataView(b.buffer).setUint32(0, value >>> 0, true); return b;
}
function zipJoin(parts: Uint8Array[]): Uint8Array {
  const size = parts.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(size); let offset = 0;
  for (const part of parts) { out.set(part, offset); offset += part.length; }
  return out;
}
function zipDosDate(date = new Date()): { time: number; day: number } {
  const year = Math.max(1980, date.getFullYear());
  return { time: (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2), day: ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate() };
}
type ZipEntry = { name: Uint8Array; crc: number; size: number; offset: number; time: number; day: number };
async function streamAlbumZip(bucket: R2Bucket, photos: { original_key: string; original_name: string; size_bytes: number; crc32: string | null }[], albumTitle: string): Promise<Response> {
  const total = photos.reduce((sum, photo) => sum + (Number(photo.size_bytes) || 0), 0);
  // ZIP32 supports files smaller than 4 GiB and up to 65,535 entries.
  if (total > 3_800_000_000 || photos.length > 60_000) {
    return new Response(JSON.stringify({ error: "Este álbum é grande demais para um único arquivo ZIP. Baixe as fotos em grupos menores." }), { status: 413, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
  }

  if (photos.some(photo => !photo.crc32 || !/^[0-9a-f]{8}$/i.test(photo.crc32))) {
    return new Response(JSON.stringify({ error: "Este álbum ainda precisa ser preparado para o download completo. Peça ao fotógrafo para abrir o painel e clicar em “Preparar download ZIP”." }), { status: 409, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
  }

  // Check every original before sending ZIP headers. A missing R2 object must
  // produce a normal JSON error, not a truncated archive after download starts.
  for (let i = 0; i < photos.length; i += 20) {
    const batch = photos.slice(i, i + 20);
    const checks = await Promise.all(batch.map(photo => bucket.head(photo.original_key)));
    if (checks.some(object => !object)) {
      console.error("ZIP interrompido: foto original ausente no R2.", { batchStart: i, batchSize: batch.length });
      return new Response(JSON.stringify({ error: "Uma ou mais fotos deste álbum não estão disponíveis no armazenamento. Avise o fotógrafo para verificar o álbum." }), { status: 409, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
    }
  }

  const encoder = new TextEncoder();
  const safeTitle = albumTitle.normalize("NFD").replace(/[\\u0300-\\u036f]/g, "").replace(/[^a-zA-Z0-9_-]+/g, "-").replace(/^-|-$/g, "").slice(0, 80) || "album";
  const headers = {
    "content-type": "application/zip",
    "content-disposition": `attachment; filename="${safeTitle}.zip"`,
    "cache-control": "private, no-store",
    "x-content-type-options": "nosniff",
    "x-album-photo-count": String(photos.length)
  };

  const generate = async function* (): AsyncGenerator<Uint8Array> {
    const entries: ZipEntry[] = [];
    let offset = 0;
    const emit = (bytes: Uint8Array) => { offset += bytes.length; return bytes; };

    for (let i = 0; i < photos.length; i++) {
      const photo = photos[i];
      const object = await bucket.get(photo.original_key);
      if (!object?.body) throw new Error("Uma das fotos deste álbum não está disponível.");
      const original = (photo.original_name || `foto-${i + 1}.jpg`).replace(/[\\r\\n"]/g, "_").replace(/[\\/\\\\]/g, "_").slice(0, 180);
      const filename = encoder.encode(`${String(i + 1).padStart(4, "0")}-${original}`);
      const stamp = zipDosDate();
      const localOffset = offset;
      const crc = Number.parseInt(photo.crc32!, 16) >>> 0;
      const expectedSize = Number(photo.size_bytes);

      // Write CRC and sizes in the local header. This uses the simplest
      // ZIP_STORED layout and avoids data descriptors for broad extractor compatibility.
      yield emit(zipJoin([
        zipU32(0x04034b50), zipU16(20), zipU16(0x0800), zipU16(0),
        zipU16(stamp.time), zipU16(stamp.day), zipU32(crc), zipU32(expectedSize),
        zipU32(expectedSize), zipU16(filename.length), zipU16(0), filename
      ]));

      const reader = object.body.getReader();
      let size = 0;
      try {
        while (true) {
          const part = await reader.read();
          if (part.done) break;
          const chunk = part.value;
          size += chunk.byteLength;
          if (size > 0xffffffff || offset > 0xffffffff - chunk.byteLength) throw new Error("O arquivo ZIP excedeu o limite de tamanho.");
          if (chunk.byteLength) yield emit(chunk);
        }
      } finally {
        reader.releaseLock();
      }

      if (size !== Number(photo.size_bytes)) throw new Error("O tamanho de uma foto não corresponde ao cadastro do álbum.");
      entries.push({ name: filename, crc, size, offset: localOffset, time: stamp.time, day: stamp.day });
      if (offset > 0xffffffff) throw new Error("O arquivo ZIP excedeu o limite de tamanho.");
    }

    const centralOffset = offset;
    for (const entry of entries) {
      yield emit(zipJoin([
        zipU32(0x02014b50), zipU16(20), zipU16(20), zipU16(0x0800), zipU16(0),
        zipU16(entry.time), zipU16(entry.day), zipU32(entry.crc), zipU32(entry.size),
        zipU32(entry.size), zipU16(entry.name.length), zipU16(0), zipU16(0),
        zipU16(0), zipU16(0), zipU32(0), zipU32(entry.offset), entry.name
      ]));
    }
    const centralSize = offset - centralOffset;
    yield emit(zipJoin([
      zipU32(0x06054b50), zipU16(0), zipU16(0), zipU16(entries.length),
      zipU16(entries.length), zipU32(centralSize), zipU32(centralOffset), zipU16(0)
    ]));
  };

  const iterator = generate();
  const body = new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const item = await iterator.next();
        if (item.done) controller.close();
        else controller.enqueue(item.value);
      } catch (error) {
        console.error("Falha ao gerar ZIP do álbum:", error);
        controller.error(error);
      }
    },
    async cancel() {
      await iterator.return(undefined);
    }
  }, { highWaterMark: 1 });

  return new Response(body, { headers });
}

const CLIENT_SESSION_COOKIE = "mgcm_client_session";
function clientCookie(token: string, maxAge: number) {
  return `${CLIENT_SESSION_COOKIE}=${token}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=${maxAge}`;
}
function readClientCookie(header: string | null): string | null {
  const part = header?.split(";").map(v=>v.trim()).find(v=>v.startsWith(CLIENT_SESSION_COOKIE+"="));
  return part ? decodeURIComponent(part.slice(CLIENT_SESSION_COOKIE.length+1)) : null;
}
async function currentClient(c: any) {
  const token=readClientCookie(c.req.header("Cookie")??null);
  if(!token)return null;
  return await c.env.DB.prepare(
    "SELECT s.album_id,a.title,a.slug FROM mgcm_client_sessions s JOIN mgcm_albums a ON a.id=s.album_id WHERE s.id_hash=? AND s.expires_at>? AND a.is_published=1"
  ).bind(await sha256(token),new Date().toISOString()).first<{album_id:string;title:string;slug:string}>();
}
app.post("/api/client/login",async c=>{
  if(!sameOrigin(c.req.raw))return c.json({error:"Origem não autorizada."},403);
  const body=await c.req.json<{album?:string;password?:string}>().catch(()=>({}));
  if(!validText(body.album,1,160)||!validText(body.password,1,200))return c.json({error:"Informe o nome do álbum e a senha."},400);
  const album=await c.env.DB.prepare("SELECT id,slug,title,password_hash FROM mgcm_albums WHERE is_published=1 AND (lower(title)=lower(?) OR lower(slug)=lower(?)) LIMIT 1")
    .bind(body.album.trim(),body.album.trim()).first<{id:string;slug:string;title:string;password_hash:string}>();
  if(!album||!(await verifyPassword(body.password,album.password_hash)))return c.json({error:"Álbum ou senha não encontrados. Confira os dados recebidos."},401);
  const token=randomToken();
  const expires=new Date(Date.now()+12*60*60*1000).toISOString();
  await c.env.DB.prepare("INSERT INTO mgcm_client_sessions (id_hash,album_id,expires_at) VALUES (?,?,?)")
    .bind(await sha256(token),album.id,expires).run();
  return new Response(JSON.stringify({ok:true,title:album.title}),{headers:{"content-type":"application/json; charset=utf-8","set-cookie":clientCookie(token,12*60*60),"cache-control":"no-store"}});
});
app.get("/api/client/gallery",async c=>{
  const client=await currentClient(c);
  if(!client)return c.json({error:"Sua sessão expirou. Entre novamente com o nome e a senha do álbum."},401);
  const album=await c.env.DB.prepare("SELECT drive_folder_url FROM mgcm_albums WHERE id=?").bind(client.album_id).first<{drive_folder_url:string|null}>();
  const rows=await c.env.DB.prepare("SELECT id,original_name,thumbnail_key,crc32 FROM mgcm_photos WHERE album_id=? ORDER BY created_at ASC")
    .bind(client.album_id).all<{id:string;original_name:string;thumbnail_key:string|null;crc32:string|null}>();
  const photos=rows.results??[];
  const zipReady=photos.length>0&&photos.every(p=>Boolean(p.crc32&&/^[0-9a-f]{8}$/i.test(p.crc32)));
  return c.json({album:client.title,driveFolderUrl:album?.drive_folder_url??null,zipReady,photoCount:photos.length,photos:photos.map(p=>({id:p.id,name:p.original_name,thumbnail:p.thumbnail_key?"/api/client/photo/"+p.id+"?preview=1":"/api/client/photo/"+p.id,download:"/api/client/photo/"+p.id+"?download=1"}))},200,{"cache-control":"no-store"});
});

app.get("/api/client/gallery/download", async c => {
  const client = await currentClient(c);
  if (!client) return c.json({ error: "Sua sessão expirou. Entre novamente com o nome e a senha do álbum." }, 401);
  const rows = await c.env.DB.prepare("SELECT original_key,original_name,size_bytes,crc32 FROM mgcm_photos WHERE album_id=? ORDER BY created_at ASC")
    .bind(client.album_id).all<{ original_key: string; original_name: string; size_bytes: number; crc32: string | null }>();
  const photos = rows.results ?? [];
  if (!photos.length) return c.json({ error: "Este álbum ainda não possui fotografias." }, 404);
  return streamAlbumZip(c.env.PHOTOS, photos, client.title);
});
app.post("/api/client/gallery/download-matched", async c => {
  if (!sameOrigin(c.req.raw)) return c.json({ error: "Origem não autorizada." }, 403);
  const client = await currentClient(c);
  if (!client) return c.json({ error: "Sua sessão expirou. Entre novamente com o nome e a senha do álbum." }, 401);
  const body = await c.req.json<{ ids?: unknown }>().catch(() => ({}));
  if (!Array.isArray(body.ids) || body.ids.length < 1 || body.ids.length > 1000 || body.ids.some(id => typeof id !== "string" || id.length > 80)) {
    return c.json({ error: "Selecione pelo menos uma foto encontrada." }, 400);
  }
  const wanted = new Set(body.ids as string[]);
  const rows = await c.env.DB.prepare("SELECT id,original_key,original_name,size_bytes,crc32 FROM mgcm_photos WHERE album_id=? ORDER BY created_at ASC")
    .bind(client.album_id).all<{id:string;original_key:string;original_name:string;size_bytes:number;crc32:string|null}>();
  const photos = (rows.results ?? []).filter(photo => wanted.has(photo.id));
  if (!photos.length) return c.json({ error: "Nenhuma foto encontrada para baixar." }, 404);
  return streamAlbumZip(c.env.PHOTOS, photos, client.title + "-fotos-encontradas");
});

app.get("/api/client/photo/:id",async c=>{
  const client=await currentClient(c);
  if(!client)return c.json({error:"Acesso expirado."},401);
  const photo=await c.env.DB.prepare("SELECT original_key,thumbnail_key,original_name,mime_type FROM mgcm_photos WHERE id=? AND album_id=?")
    .bind(c.req.param("id"),client.album_id).first<{original_key:string;thumbnail_key:string|null;original_name:string;mime_type:string}>();
  if(!photo)return c.notFound();
  const preview=c.req.query("preview")==="1"&&photo.thumbnail_key;
  const object=await c.env.PHOTOS.get(preview?photo.thumbnail_key!:photo.original_key);
  if(!object)return c.notFound();
  const download=c.req.query("download")==="1";
  const safeName=photo.original_name.replace(/[\r\n"]/g,"_");
  return new Response(object.body,{headers:{"content-type":preview?"image/webp":photo.mime_type,"content-disposition":download?`attachment; filename="${safeName}"`:"inline","cache-control":"private, no-store","x-content-type-options":"nosniff"}});
});
app.post("/api/client/logout",async c=>{
  const token=readClientCookie(c.req.header("Cookie")??null);
  if(token)await c.env.DB.prepare("DELETE FROM mgcm_client_sessions WHERE id_hash=?").bind(await sha256(token)).run();
  return new Response(JSON.stringify({ok:true}),{headers:{"content-type":"application/json","set-cookie":clientCookie("",0),"cache-control":"no-store"}});
});


app.get("/api/events", async (c) => {
  const rows = await c.env.DB.prepare("SELECT id,title,description,created_at FROM mgcm_event_photos ORDER BY created_at DESC")
    .all<{id:string;title:string;description:string|null;created_at:string}>();
  return c.json({ events: (rows.results ?? []).map(row => ({ id: row.id, title: row.title, description: row.description || "", createdAt: row.created_at, image: "/api/events/" + row.id + "/image" })) }, 200, { "cache-control": "no-store" });
});
app.get("/api/events/:id/image", async (c) => {
  const row = await c.env.DB.prepare("SELECT object_key,mime_type FROM mgcm_event_photos WHERE id=?").bind(c.req.param("id")).first<{object_key:string;mime_type:string}>();
  if (!row) return c.notFound();
  const object = await c.env.PHOTOS.get(row.object_key);
  if (!object) return c.notFound();
  return new Response(object.body, { headers: { "content-type": row.mime_type, "content-disposition": "inline", "cache-control": "public, max-age=3600", "x-content-type-options": "nosniff" } });
});
app.get("/api/admin/events", async (c) => {
  if (!(await currentAdmin(c))) return c.json({ error: "Acesso não autorizado." }, 401);
  const rows = await c.env.DB.prepare("SELECT id,title,description,created_at FROM mgcm_event_photos ORDER BY created_at DESC")
    .all<{id:string;title:string;description:string|null;created_at:string}>();
  return c.json({ events: rows.results ?? [] }, 200, { "cache-control": "no-store" });
});
app.post("/api/admin/events", async (c) => {
  if (!sameOrigin(c.req.raw)) return c.json({ error: "Origem não autorizada." }, 403);
  if (!(await currentAdmin(c))) return c.json({ error: "Acesso não autorizado." }, 401);
  const form = await c.req.formData();
  const title = String(form.get("title") || "").trim();
  const description = String(form.get("description") || "").trim();
  const file = form.get("photo");
  if (!validText(title, 2, 160) || description.length > 500 || !(file instanceof File)) return c.json({ error: "Informe o nome do evento e selecione uma foto." }, 400);
  const extensions: Record<string,string> = { "image/jpeg":"jpg", "image/png":"png", "image/webp":"webp" };
  const ext = extensions[file.type];
  if (!ext || file.size < 1 || file.size > 25 * 1024 * 1024) return c.json({ error: "Use JPG, PNG ou WebP com até 25 MB por foto." }, 400);
  const id = crypto.randomUUID();
  const key = "events/" + id + "." + ext;
  try {
    await c.env.PHOTOS.put(key, file.stream(), { httpMetadata: { contentType: file.type } });
    await c.env.DB.prepare("INSERT INTO mgcm_event_photos (id,title,description,object_key,mime_type,size_bytes) VALUES (?,?,?,?,?,?)")
      .bind(id, title, description || null, key, file.type, file.size).run();
    return c.json({ ok: true, event: { id, title } }, 201);
  } catch (error) {
    await c.env.PHOTOS.delete(key).catch(() => {});
    console.error("Falha ao publicar foto de evento:", error);
    return c.json({ error: "Não foi possível publicar esta foto." }, 500);
  }
});
app.delete("/api/admin/events/:id", async (c) => {
  if (!sameOrigin(c.req.raw)) return c.json({ error: "Origem não autorizada." }, 403);
  if (!(await currentAdmin(c))) return c.json({ error: "Acesso não autorizado." }, 401);
  const id = c.req.param("id");
  const row = await c.env.DB.prepare("SELECT object_key FROM mgcm_event_photos WHERE id=?").bind(id).first<{object_key:string}>();
  if (!row) return c.notFound();
  await c.env.PHOTOS.delete(row.object_key);
  await c.env.DB.prepare("DELETE FROM mgcm_event_photos WHERE id=?").bind(id).run();
  return c.json({ ok: true });
});

app.all("*", (c) => c.env.ASSETS.fetch(c.req.raw));
export default app;
