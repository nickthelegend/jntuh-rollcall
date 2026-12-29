import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import handler from '../api/index.js'
import { connect, readCampus, saveCampus } from '../server/database.js'
import { digest, provision } from '../server/security.js'
import { mutate } from '../server/domain.js'
import { seed } from '../server/demo.js'

async function call(action, data={}, cookie='', exam=false, origin=process.env.LAB_ORIGIN) {
  const url = '/api?action=' + action
  const headers = {origin, cookie, 'content-type':'application/json'}
  if (exam) headers['x-safeexambrowser-configkeyhash'] = digest(origin+url+process.env.SEB_CONFIG_KEY)
  const result = {}
  await handler({method:'POST',url,headers,body:data},{
    setHeader(k,v) { if (k === 'Set-Cookie') result.cookie = v.split(';')[0] },
    end(raw) { result.status = this.statusCode; result.state = JSON.parse(raw) }
  })
  return result
}

test('browser demo fallback requires an explicit API response. Campus fails closed without configuration', async () => {
  delete process.env.MONGODB_URI
  process.env.LAB_MODE = 'demo'
  assert.deepEqual((await call('state')).state,{local:true})
  assert.equal((await call('login',{id:'faculty'})).status,409)
  process.env.LAB_MODE = 'campus'
  assert.equal((await call('state')).status,503)
})

// Run with LAB_TEST_MONGO=mongodb://127.0.0.1:27017 npm test. Uses a random
// temporary database only. Judge0 transport is simulated locally with fixed output.
test('campus API, live MongoDB, session isolation, Judge0 protocol and concurrent edits',
  {skip:!process.env.LAB_TEST_MONGO}, async t => {
    const fake = createServer(async (req,res) => {
      if (req.method === 'POST') {
        let body = ''
        for await (const chunk of req) body += chunk
        const assignment = JSON.parse(body)
        assert.equal(assignment.enable_network,false)
        assert.equal(assignment.language_id,63)
        res.end(JSON.stringify({token:'sample'}))
      } else res.end(JSON.stringify({status:{id:3},stdout:Buffer.from('NO').toString('base64')}))
    })
    fake.listen(0,'127.0.0.1')
    await once(fake,'listening')
    t.after(()=>fake.close())
    const env = process.env
    Object.assign(env,{LAB_MODE:'campus',MONGODB_URI:env.LAB_TEST_MONGO, LAB_ORIGIN:'https://lab.internal',
      LAB_DB:'labtest_'+crypto.randomUUID().replaceAll('-',''), SEB_CONFIG_KEY:'a'.repeat(64),
      JUDGE0_URL:'http://127.0.0.1:'+fake.address().port})
    delete env.SEB_BROWSER_KEYS
    const {db,client} = await connect(env)
    t.after(async()=>{ await db.dropDatabase(); await client.close() })
    const {users,problems} = seed()
    const password = crypto.randomUUID()
    for (const u of users.slice(0,2)) await db.collection('users').insertOne(await provision({...u,password}))
    assert.equal((await call('state',{},'',false,'https://wrong.internal')).status,403)
    assert.equal((await call('login',{id:'student',password:'bad'})).status,401)
    const student = await call('login',{id:'student',password})
    const teacher = await call('login',{id:'faculty',password})
    assert.equal(student.state.me.id,'student')
    assert.equal(teacher.state.me.id,'faculty')
    assert.ok(!JSON.stringify(teacher.state).includes('credential'))
    const imported = await call('import',{problems:[problems[0]]},teacher.cookie)
    const publish = {problemId:imported.state.problems[0].id,kind:'exam',section:users[0].section,
      opensAt:new Date(Date.now()-5000).toISOString(), dueAt:new Date(Date.now()+3600000).toISOString()}
    assert.equal((await call('post',publish,student.cookie)).status,403)
    const posted = await call('post',publish,teacher.cookie)
    const work = {assignmentId:posted.state.assignments[0].id,code:'function solve(){ return "NO" }',
      outputs:problems[0].tests.map(q=>({actual:q.expected}))}
    assert.equal((await call('start',work,student.cookie)).status,403)
    const started = await call('start',work,student.cookie,true)
    assert.equal(started.state.problems[0].description,problems[0].description)
    const stale = await readCampus(db,users[0])
    const staleChange = mutate(stale.store,
      {me:users[0],mode:'campus',examReady:true,now:Date.now()},'save',work)
    const submit = await call('submit',work,student.cookie,true)
    assert.equal(submit.state.result.passed,3)
    assert.equal(submit.state.result.verified,true)
    await assert.rejects(()=>saveCampus(db,users[0],staleChange,stale.versions), /changed/)
    assert.equal((await call('save',work,student.cookie,true)).status,409)
    assert.equal((await call('state',{},student.cookie)).state.attempts[0].code,'')
    assert.equal((await call('state',{},teacher.cookie)).state.attempts[0].code,work.code)
    await call('logout',{},student.cookie)
    assert.equal((await call('state',{},student.cookie)).state.me,null)
  })
