# 🗄️ Databáze Setup - Upstash Redis

## 🚀 Krok za krokem

### 1. Vytvoř Upstash účet
1. Jdi na: https://console.upstash.com/
2. **Sign up** s GitHub nebo email
3. **Zdarma tier** - žádná kreditka

### 2. Vytvoř Redis databázi
1. Klikni **"Create Database"**
2. **Name:** `pismenka-db`
3. **Region:** Europe (nejblíže k tobě)
4. **Type:** Regional (zdarma)
5. **Klikni "Create"**

### 3. Získej přístupové údaje
1. **V databázi klikni na "Connect"**
2. **Zkopíruj:**
   - `UPSTASH_REDIS_REST_URL`
   - `UPSTASH_REDIS_REST_TOKEN`

### 4. Nastav proměnné v Netlify
1. **Jdi do Netlify dashboardu**
2. **Vyber projekt "pismenka"**
3. **Site configuration → Environment variables → Add a variable**
4. **Přidej:**
   ```
   UPSTASH_REDIS_REST_URL = tvoje_url
   UPSTASH_REDIS_REST_TOKEN = tvuj_token
   ADMIN_PASSWORD = tvoje_admin_heslo
   ```
5. **Save**

### 5. Redeploy
1. **V Netlify: Deploys → Trigger deploy → Deploy site**
2. **Nebo:** Push cokoliv do GitHubu

## ✅ Test
- Otevři `pismenka.inspiruj.se/api/game?action=health_check`
- V odpovědi by mělo být `"database": "Redis"` a `"connected": true`

## 🔧 Fallback
Pokud Redis nefunguje, hra automaticky použije memory storage (nefunkční mezi počítači).

---

**📊 Co Redis ukládá:**
- ✅ Výsledky každého dne (smažou se samy po 45 dnech)
- ✅ Slovo dne
- ✅ Počítadla pro statistiky a ochranu proti spamu
