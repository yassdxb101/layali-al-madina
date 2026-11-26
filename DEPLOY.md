# كيفاش تنشر لعبة "ليالي المدينة" وتصيفط الرابط لصحابك

عندك طريقتين فريين. **الطريقة 1** أسرع (للتجربة اليوم)، و**الطريقة 2** كتعطيك رابط دائم.

---

## الطريقة 1: رابط مؤقت من الكمبيوتر ديالك (Cloudflare Tunnel)
بلا حساب. الكمبيوتر خاصو يبقى شاعل واللعبة خدامة (`npm start`).

1. خلي نافذة `npm start` محلولة (خاص يبان `listening on :3000`).
2. حمل `cloudflared-windows-amd64.exe` من:
   https://github.com/cloudflare/cloudflared/releases/latest
3. حطو فنفس الدوسي ديال اللعبة (اللي فيه `package.json`).
4. حل نافذة Terminal **جديدة** فهاد الدوسي (كتب `cmd` فشريط العنوان + Enter) وكتب:

       cloudflared-windows-amd64.exe tunnel --url http://localhost:3000

5. قلب فالنافذة على رابط كيشبه `https://xxxx-xxxx.trycloudflare.com`، هادا هو الرابط ديالك.
6. صيفطو لصحابك. الرابط كيتبدل كل مرة تعاود تشغل الأمر.

---

## الطريقة 2: Render (رابط دائم ومجاني)
الملاحظة: السيرفر الفري كينعس بعد 15 دقيقة بلا استعمال. أول فتح من بعد كياخد حوالي 30 ثانية، ومن بعد كيخدم عادي.

### أ) حط الكود على GitHub
1. صاوب حساب على https://github.com (إيلا ما عندكش).
2. كليكي على **New repository**، سميه `layali-al-madina`، خليه **Public**، وكليكي **Create repository**.
3. كليكي على **uploading an existing file**.
4. جر ليها **المحتوى** ديال دوسي اللعبة (`server`, `public`, `test`, `package.json`, `package-lock.json`, `render.yaml`...). **ما تجرش `node_modules`**.
5. كليكي **Commit changes**.

### ب) النشر على Render
1. صاوب حساب على https://render.com (تقدر تدخل بحساب GitHub).
2. كليكي **New +** ثم **Web Service**، وختار الـ repo `layali-al-madina`.
3. الإعدادات:
   - **Runtime**: Node
   - **Build Command**: `npm install`
   - **Start Command**: `npm start`
   - **Instance Type**: Free
4. كليكي **Create Web Service** وتسنى 2-3 دقايق.
5. فوق فالصفحة غادي يبان الرابط `https://layali-al-madina-xxxx.onrender.com`. هادا هو الرابط ديال اللعبة.

---

## تثبيت اللعبة فالتيليفون (بحال app)
- **Android (Chrome)**: حل الرابط، وكليكي على **ثبت دابا** فالصفحة الرئيسية، ولا القائمة ⋮ ثم **Install app**.
- **iPhone (Safari فقط)**: حل الرابط، ضغط على زر المشاركة (Share) ثم **Add to Home Screen**.

غادي تبان أيقونة اللعبة فالتيليفون وتتحل بلا شريط المتصفح.

## باش تعدل اللعبة من بعد
عدل الكود، وعاود ارفعو لـ GitHub. Render كيحدث الرابط بوحدو.

---

## تفعيل الصوت (LiveKit)
الصوت كيخدم غير إيلا زدتي 3 متغيرات فـ Render. بلاهم اللعبة كتخدم عادي بالكتابة، وزر الصوت ما كيبانش.

1. فـ Render، حل الـ Web Service ديالك ثم **Environment**.
2. كليكي **Add Environment Variable** وزيد هادو واحد بواحد:

   | Key | Value |
   |---|---|
   | `LIVEKIT_URL` | `wss://layali-al-madina-fx066zpn.livekit.cloud` |
   | `LIVEKIT_API_KEY` | الـ API Key من LiveKit |
   | `LIVEKIT_API_SECRET` | الـ API Secret من LiveKit |

3. كليكي **Save Changes**. Render غادي يعاود يشغل السيرفر وحدو.
4. **ما تحطش الـ API Secret فـ GitHub ولا تصيفطو لشي حد.**

### كيفاش كيخدم الصوت فاللعبة
- **قاعة الانتظار، النهار، التصويت**: الأحياء كيهضرو، والموتى كيسمعو غير.
- **الليل**: المدينة ساكتة، والمافيا (والعرّاب) الأحياء كيهضرو بينهم غير فقناة سرية.
- بعد ما تسالي اللعبة: الكل كيهضر.
- المتصفح غادي يسول على الإذن ديال الميكرو أول مرة.
