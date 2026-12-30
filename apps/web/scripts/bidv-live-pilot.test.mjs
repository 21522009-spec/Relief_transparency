import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { once } from 'node:events';
import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { openPilot, pilotConfig, pilotServers } from './bidv-live-pilot.mjs';

// Local fixtures only. Never load provider, account, or webhook credentials from the environment.
const cfg = { parent:'0000000000', va:'96247EXAMPLEONLY', holder:'Tài khoản giả', secret:'synthetic-fixture-key-not-used-externally' };

test('activation and data separation fail closed', () => {
  assert.throws(() => pilotConfig({}));
  const env = { BIDV_PILOT_CONFIRM:'I_AUTHORIZE_ONE_10000_VND_DEMO', BIDV_PILOT_PARENT:cfg.parent, BIDV_PILOT_VA:cfg.va,
    BIDV_PILOT_HOLDER:cfg.holder, BIDV_PILOT_SECRET:cfg.secret };
  assert.deepEqual(pilotConfig(env),cfg);
  assert.throws(() => pilotConfig({ ...env, BIDV_PILOT_VA:'SBSEPAYTESTVA' }));
  assert.throws(() => pilotConfig({ ...env, SEPAY_TEST_WEBHOOK_SECRET:cfg.secret }));
  const db = new DatabaseSync(':memory:');
  db.exec("CREATE TABLE fiat_environment (mode TEXT); INSERT INTO fiat_environment VALUES ('test')");
  assert.throws(() => openPilot(db,cfg), /Không dùng chung/);
  db.close();
});
test('local HTTP only confirms an exact signed SePay-shaped BIDV payment once', async () => {
  const db = new DatabaseSync(':memory:');
  const pilot = openPilot(db,cfg);
  const { ui, callback } = pilotServers(pilot,cfg);
  for (const socket of [ui,callback]) { socket.listen(0,'127.0.0.1'); await once(socket,'listening'); }
  try {
    const receiver = 'http://127.0.0.1:' + callback.address().port;
    const page = 'http://127.0.0.1:' + ui.address().port;
    const code = pilot.read().code;
    assert.match(await (await fetch(page)).text(), /Đang chờ xác nhận từ SePay/);
    assert.equal(await fetch(receiver).then(res=>res.status),404);
    const event = { id:57, gateway:'BIDV', transferType:'in', transferAmount:10000, referenceCode:'fixture-57',
      accountNumber:cfg.parent, subAccount:cfg.va, code:null, content:code + ' kiem thu' };
    const post = (data, key = cfg.secret, time = Math.floor(Date.now()/1000)) => {
      const body = JSON.stringify(data);
      const signature = createHmac('sha256',key).update(time + '.').update(body).digest('hex');
      return fetch(receiver + '/bidv-pilot/sepay',{method:'POST',headers:{'content-type':'application/json',
        'x-sepay-timestamp':String(time),'x-sepay-signature':'sha256='+signature},body});
    };
    assert.equal(await post(event,'wrong-key').then(r=>r.status),401);
    assert.equal(await post(event,cfg.secret,Math.floor(Date.now()/1000)-1000).then(r=>r.status),401);
    for (const delta of [{id:0},{transferAmount:9999},{transferType:'out'},{subAccount:'96247WRONG'},
        {accountNumber:'1111111111'},{gateway:'ACB'},{content:'not the code'},{code:'NT5470000000000'},
        {content:code+' NT5470000000000'}]) {
      assert.deepEqual(await post({...event,...delta}).then(r=>r.json()),{success:true});
      assert.equal(pilot.read().confirmedAt,null);
    }
    assert.deepEqual(await post(event).then(r=>r.json()),{success:true});
    const when = pilot.read().confirmedAt;
    assert.ok(when);
    assert.deepEqual(await post(event).then(r=>r.json()),{success:true});
    assert.equal(pilot.read().confirmedAt,when);
    assert.equal(openPilot(db,cfg).read().confirmedAt,when);
    assert.throws(() => openPilot(db,{ ...cfg, va:'96247OTHER' }), /không khớp/);
    const result = await (await fetch(page)).text();
    assert.match(result,/Đã nhận · SePay đã báo có/);
    assert.doesNotMatch(result,/vietqr.app/);
  } finally {
    await Promise.all([ui,callback].map(socket => new Promise(done=>socket.close(done))));
    db.close();
  }
});
