# Backend update (Node.js, Render)

Sirf ye files badli/nayi hain. Apne backend project me same jagah par daal do (replace).

Nayi files: src/admin/admin.html, src/controllers/admin.js, src/controllers/redeem.js, src/middleware/admin.js
Badli files: prisma/schema.prisma, src/app.js, src/config.js, src/routes/index.js, src/controllers/auth.js, src/middleware/auth.js, src/middleware/error.js, .env.example

## Deploy se pehle (Render)
1. Render > Environment me ek naya variable add karo:  ADMIN_KEY = (lamba secret, min 8 characters)
2. Deploy karo. `npm start` apne aap `prisma db push` chalata hai, to naye collections (redeem_codes, redeem_uses) aur user ke naye fields ban jayenge. Purane users ka data nahi badlega.
3. Admin panel kholo:  https://YOUR-APP.onrender.com/admin   (ADMIN_KEY dalke andar jao)

## Kya kya hai
- Redeem code: admin panel me code banao (kitne din PRO, kitne users use kar sakte hain, code ki expiry date, note). User app se POST /api/redeem/apply.
- Suspend: user suspend karo. Us Gmail se login/app kholne par "Your ID is suspended" aata hai.
- Delete: user ka poora data database se permanently hat jata hai.
- Ek user ek code sirf ek baar use kar sakta hai. Pehle se PRO ho to din purane end date ke baad jud jate hain.

## Permissions save (nayi)
- User ke saath allowed permissions ki list save hoti hai (PUT/GET /api/user/permissions). Files: prisma/schema.prisma, src/controllers/user.js, src/routes/index.js
