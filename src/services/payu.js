const crypto = require('crypto');
const config = require('../config');

/** Verifies a transaction directly with PayU (server-to-server verify_payment API). */
async function verifyTxn(txnid) {
  const { key, salt, baseUrl } = config.payu;
  const command = 'verify_payment';
  const hash = crypto.createHash('sha512').update(`${key}|${command}|${txnid}|${salt}`).digest('hex');
  const url = baseUrl.includes('test') ? 'https://test.payu.in/merchant/postservice?form=2' : 'https://info.payu.in/merchant/postservice?form=2';
  const r = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ key, command, var1: txnid, hash }).toString(),
  });
  const j = await r.json();
  const d = j && j.transaction_details && j.transaction_details[txnid];
  return d ? { status: d.status, amount: parseFloat(d.amount), mihpayid: d.mihpayid } : null;
}
/** Builds the signed PayU checkout request. The SALT never leaves the server. */
function buildRequest({ txnid, amount, productinfo, name, email, phone, orderId }) {
  const { key, salt, baseUrl } = config.payu;
  const f = {
    key,
    txnid,
    amount: Number(amount).toFixed(2),
    productinfo,
    firstname: (String(name).replace(/[^a-zA-Z0-9 ]/g, '').trim().slice(0, 40)) || 'User',
    email,
    phone,
    surl: `${config.publicApiUrl}/payu/success`,
    furl: `${config.publicApiUrl}/payu/failure`,
    udf1: orderId,
  };
  // sha512(key|txnid|amount|productinfo|firstname|email|udf1|udf2|udf3|udf4|udf5||||||salt)
  const seq = [f.key, f.txnid, f.amount, f.productinfo, f.firstname, f.email, f.udf1, '', '', '', '', '', '', '', '', '', salt].join('|');
  f.hash = crypto.createHash('sha512').update(seq).digest('hex');
  return { action: `${baseUrl}/_payment`, fields: f };
}

module.exports = { verifyTxn, buildRequest };
