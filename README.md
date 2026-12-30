<div align="center">

# Peloro Messenger

**پیام‌رسان تحت وب مدرن، سریع و مستقل (Self-Hosted)**

[![Node.js](https://img.shields.io/badge/Node.js-22%2B-339933?style=flat-square&logo=nodedotjs&logoColor=white)](https://nodejs.org)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.x-3178C6?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org)
[![React](https://img.shields.io/badge/React-19-61DAFB?style=flat-square&logo=react&logoColor=black)](https://react.dev)
[![SQLite](https://img.shields.io/badge/SQLite-Built--in-003B57?style=flat-square&logo=sqlite&logoColor=white)](https://nodejs.org/api/sqlite.html)
[![Ubuntu](https://img.shields.io/badge/Ubuntu-22%20%7C%2024%20%7C%2026-E95420?style=flat-square&logo=ubuntu&logoColor=white)](https://ubuntu.com)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue?style=flat-square)](./package.json)

پیام‌رسان کامل تحت وب و PWA با پشتیبانی بومی از **فارسی (RTL)** و **انگلیسی (LTR)**، چت آنی، پیام صوتی، ویدیو مسیج دایره‌ای، تماس صوتی و تصویری WebRTC، استوری ۲۴ ساعته، گروه‌ها، کانال‌ها، پوشه‌های سفارشی، نوتیفیکیشن پس‌زمینه (Web Push) و نصب تک‌خطی روی اوبونتو.

</div>

---

## نصب سریع (تک‌خطی) روی Ubuntu 22.04 / 24.04 / 26.04

فقط این دستور را در ترمینال سرور اجرا کنید:

```bash
curl -fsSL https://raw.githubusercontent.com/farazghri-cloud/peloro/main/install.sh | sudo bash
```

در طول نصب به صورت تعاملی از شما پرسیده می‌شود:
1. **فعال‌سازی SSL (HTTPS):**
   - **بله (`y`):** دامنه یا ساب‌دامنه (مانند `chat.example.com`) را دریافت می‌کند، **Nginx** را پیکربندی می‌کند، گواهی رایگان **Let's Encrypt SSL** با تمدید خودکار صادر می‌کند و به صورت اختیاری سرور **Coturn (STUN/TURN)** را برای پایداری کامل تماس صوتی و تصویری راه‌اندازی می‌کند.
   - **خیر (`n`):** روی پورت HTTP دلخواه (پیش‌فرض `80`) نصب می‌شود و هر زمان بعداً با دستور `sudo peloro enable-ssl` می‌توانید HTTPS را فعال کنید.

> **نکته:** مرورگرها روی سرورهای ریموت برای دسترسی به میکروفون، دوربین و نوتیفیکیشن پس‌زمینه نیازمند **HTTPS** هستند. برای تجربه کامل تماس صوتی/تصویری و ضبط صدا/ویدیو، فعال‌سازی SSL توصیه می‌شود.

---

## نصب ۱۰۰٪ آفلاین (بدون نیاز به اینترنت بین‌الملل)

**Peloro** بدون وابستگی خارجی طراحی شده است؛ دیتابیس SQLite داخلی (`node:sqlite`)، فونت محلی `Vazirmatn` و پشتیبانی داخلی از HTTPS باعث می‌شود بتوانید آن را روی سرورهای کاملاً آفلاین یا شبکه‌های داخلی راه‌اندازی کنید.

**۱. ساخت بسته آفلاین** (روی یک سیستم یا سرور دارای اینترنت):
```bash
curl -fsSL https://raw.githubusercontent.com/farazghri-cloud/peloro/main/offline-pack.sh | bash
```

**۲. انتقال فایل `peloro-offline-x64.tar.gz` به سرور مقصد و نصب آفلاین:**
```bash
tar -xzf peloro-offline-x64.tar.gz && cd peloro-offline && sudo ./install-offline.sh
```

راهنمای کامل نصب آفلاین، گواهی Self-Signed و تنظیمات شبکه داخلی در [OFFLINE_INSTALL.md](./OFFLINE_INSTALL.md) موجود است.

---

## دستورات مدیریت سرور (`peloro` CLI)

پس از نصب، ابزار خط فرمان `peloro` به صورت سراسری در دسترس است:

| دستور | توضیح |
| :--- | :--- |
| `peloro status` | نمایش وضعیت سرویس |
| `peloro restart` | راه‌اندازی مجدد سرویس |
| `peloro logs` | مشاهده لاگ‌های زنده سرویس |
| `sudo peloro update` | دریافت آخرین نسخه از گیت‌هاب، بیلد و ری‌استارت |
| `sudo peloro make-admin <username>` | ارتقای کاربر به مدیر کل (Super Admin) |
| `sudo peloro enable-ssl` | فعال‌سازی یا تغییر دامنه و گواهی Let's Encrypt SSL |
| `sudo peloro uninstall` | حذف کامل سرویس و فایل‌ها از سرور |

---

## امکانات و ویژگی‌ها

### ارتباطات و پیام‌رسانی
- **چت آنی با WebSocket:** فرمت‌بندی متن (`**bold**`، `*italic*`، `` `code` ``، `~~strike~~`، `||spoiler||`)، پاسخ (Reply)، فوروارد تکی و گروهی، ویرایش، حذف دوطرفه، پین کردن پیام، واکنش ایموجی، انتخاب چندگانه و جستجوی درون‌چت
- **پیام صوتی حرفه‌ای (Voice Notes):** ضبط با قابلیت مکث/ادامه (Pause/Resume)، پیش‌نمایش قبل از ارسال، نمایشگر موج صدا (Waveform)، تغییر سرعت پخش (`1x / 1.5x / 2x`) و سازگاری کامل با iOS Safari و Chrome
- **ویدیو مسیج دایره‌ای (Video Notes):** ضبط ویدیوی کوتاه دایره‌ای با نوار پیشرفت و سوییچ بین دوربین جلو و عقب
- **تماس صوتی و تصویری (WebRTC):** تماس P2P با پشتیبانی از سرور اختصاصی **Coturn (STUN/TURN)**، اشتراک‌گذاری صفحه (Screen Share)، کوچک‌سازی پنجره تماس، تغییر دوربین، انتخاب خروجی صدا (بلندگو/گوشی) و تاریخچه تماس‌ها
- **پیش‌نمایش لینک و افکت پیام:** نمایش خودکار کارت پیش‌نمایش لینک‌ها (ایمن در برابر SSRF) و افکت‌های انیمیشنی هنگام ارسال پیام
- **مدیا یک‌بارمصرف (View-Once):** ارسال عکس و ویدیوی یک‌بارمصرف که پس از مشاهده حذف می‌شود

### استوری، گروه‌ها و کانال‌ها
- **استوری ۲۴ ساعته:** انتشار استوری عکس، ویدیو و متنی با نوار استوری کشویی (کشیدن به پایین برای باز کردن، کشیدن به بالا برای بستن)، نمایش حلقه‌های کوچک استوری کنار عنوان در هدر، لیست بازدیدکنندگان و پاسخ مستقیم به استوری
- **گروه‌ها و کانال‌ها:** ساخت گروه و کانال عمومی (`@username`) یا خصوصی با لینک دعوت، مدیریت کامل اعضا و مدیران، حالت آهسته (Slow Mode) برای گروه‌ها، شمارنده بازدید و بخش نظرات (Comments) زیر پست‌های کانال
- **نظرسنجی و آزمون (Polls & Quizzes):** رای‌گیری ناشناس، چندگزینه‌ای و حالت کوییز با درصد زنده
- **پیام‌های ذخیره‌شده (Saved Messages):** فضای ذخیره شخصی برای یادداشت‌ها و فایل‌ها

### حریم خصوصی و امنیت
- **پیش‌نمایش مخفی چت (Ghost Peek):** با نگه‌داشتن روی هر گفتگو (یا راست‌کلیک در دسکتاپ)، پنجره شناور چت با قابلیت اسکرول بالا و پایین و منوی عملیات باز می‌شود — بدون ارسال رسید خوانده‌شدن (سین)، حتی هنگام دریافت پیام جدید
- **حریم خصوصی آخرین بازدید:** قابلیت فعال‌سازی حالت «آخرین بازدید اخیراً» (`Last seen recently`) همراه با لیست استثناها (**همیشه نمایش آنلاین به**) برای نمایش وضعیت آنلاین فقط به کاربران دلخواه
- **مدیریت حساب و امنیت:** مسدودسازی کاربر، پیام‌های خودتخریب (Auto-Delete)، مدیریت نشست‌های فعال (Active Sessions)، تغییر رمز عبور، حذف دائمی حساب کاربری (با آزادسازی آیدی) و احراز هویت JWT
- **پنل مدیریت (Admin Panel):** آمار لحظه‌ای سیستم، مدیریت کاربران، مسدودسازی/رفع مسدودسازی، بازنشانی رمز عبور، مدیریت گروه‌ها و کانال‌ها و کنترل فعال/غیرفعال بودن ثبت‌نام

### تجربه کاربری، PWA و شخصی‌سازی
- **اپلیکیشن پیشرونده (PWA) و نوتیفیکیشن پس‌زمینه:** نصب مستقیم روی آیفون (Add to Home Screen) و اندروید، پشتیبانی از Web Push در زمان بسته بودن برنامه و تنظیمات تفکیک‌شده اعلان برای چت شخصی، گروه‌ها و کانال‌ها
- **گالری چندتصویری پروفایل:** افزودن چندین عکس پروفایل، انتخاب تصویر اصلی و نمایش تمام‌صفحه گالری کاربران
- **پوشه‌های سفارشی و کد QR:** ساخت پوشه‌های دلخواه برای دسته‌بندی چت‌ها، اشتراک‌گذاری سریع پروفایل و لینک دعوت از طریق کد QR آفلاین و استیکرهای سفارشی
- **شخصی‌سازی کامل ظاهر:** ۴ پوسته (`Night Blue`، `Day Classic`، `Tinted Dark`، `Midnight OLED`)، ۷ رنگ تاکیدی (Accent)، پس‌زمینه‌های آماده و آپلود والپیپر دلخواه، تنظیم اندازه فونت، کش هوشمند رسانه‌های دانلودشده (SHA-256 Deduplication) و سوییچ آنی **فارسی (RTL)** / **انگلیسی (LTR)**

---

## معماری و فناوری‌ها

```text
peloro/
├── client/          # React 19 + TypeScript + Vite + Zustand + Socket.IO Client (PWA)
├── server/          # Node.js 22 (Built-in SQLite) + Express + Socket.IO + Web Push
├── install.sh       # نصب خودکار تک‌خطی روی اوبونتو ۲۲ / ۲۴ / ۲۶ + Nginx + Certbot + Coturn
├── offline-pack.sh  # سازنده بسته نصبی ۱۰۰٪ آفلاین (شامل Node.js 22 و فایل‌های بیلدشده)
├── install-offline.sh
├── Dockerfile
└── docker-compose.yml
```

---

## اجرای محلی (Development) و Docker

### اجرای مستقیم (نیازمند Node.js 22.13+)

```bash
git clone https://github.com/farazghri-cloud/peloro.git
cd peloro
npm run install:all
npm run build
npm start
```

برنامه به صورت پیش‌فرض روی `http://localhost:3000` اجرا می‌شود.

### اجرا با Docker Compose

```bash
docker compose up -d --build
```

---

## مجوز (License)

این پروژه تحت مجوز **MIT** منتشر شده است.
