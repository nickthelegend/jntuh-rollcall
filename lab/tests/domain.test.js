import test from 'node:test'
import assert from 'node:assert/strict'
import { getQuickJS } from 'quickjs-emscripten'
import { seed } from '../server/demo.js'
import { mutate, view, runRequest, sections } from '../server/domain.js'
import { authenticate, digest, examReady, provision, verifyCampus } from '../server/security.js'
import { evaluate } from '../runner/evaluate.js'
import { judge } from '../runner/judge.js'

const now = Date.parse('2026-05-10T18:29:00Z')
function setup() {
  const store = seed(now)
  const [me, teacher, admin] = store.users
  const student = {now, me, mode:'campus', examReady:false}
  return { store, student, faculty:{...student, me:teacher}, coordinator:{...student, me:admin} }
}

test('students see their own work only, with scoped staff and assignment access', () => {
  const {store, student, faculty, coordinator} = setup()
  const state = view(store,student)
  assert.equal(state.attempts.length, 0)
  assert.equal(state.users.filter(u => u.role === 'student').length, 1)
  assert.ok(!state.problems.some(q => q.id === 'path'))
  assert.throws(() => mutate(store, student, 'comment', {attemptId:store.attempts[0].id,text:'x'}))
  assert.throws(() => mutate(store, student, 'import', {problems:[store.problems[0]]}))
  const assignment = {...state.assignments[0], section:sections[2]}
  assert.throws(() => mutate(store, faculty, 'post', assignment))
  mutate(store, coordinator, 'post', assignment)
  assert.equal(view(store, coordinator).assignments.length, state.assignments.length + 1)
  assert.equal(view(store, faculty).assignments.length, state.assignments.length)
  assert.equal(view(store, student).assignments.length, state.assignments.length)
})

test('practice rotates within a course at IST midnight while preserving earlier attempts', () => {
  const {store,student} = setup()
  const today = view(store,student).assignments.find(a => a.kind === 'practice')
  const data = {assignmentId:today.id,code:'today'}
  mutate(store,student,'save',data)
  const later = {...student,now:now+60000}
  const tomorrow = view(store,later).assignments.filter(a => a.kind === 'practice')
  assert.equal(tomorrow.length,2)
  assert.equal(tomorrow[0].id,today.id)
  assert.notEqual(tomorrow[1].problemId,today.problemId)
  assert.equal(tomorrow[0].dueAt,tomorrow[1].opensAt)
  assert.throws(() => mutate(store,later,'save',data),/deadline/)
})

test('a practice receipt identifies its dated assignment even after another post', () => {
  const {store,coordinator} = setup()
  const data = {...store.assignments[1], problemId:'brackets', problemIds:['brackets','reverse']}
  const {result} = mutate(store,coordinator,'post',data)
  mutate(store,coordinator,'post',store.assignments[2])
  const item = view(store,coordinator).assignments.find(a => a.id.startsWith(result.postedId + '@'))
  assert.equal(item.problemId,'brackets')
})

test('editing a tested draft invalidates its score in the faculty view until retested', () => {
  const {store,student,faculty} = setup()
  const work = {assignmentId:'lab-brackets',code:store.attempts[0].code}
  const outputs = store.problems[0].tests.map(t => ({actual:t.expected}))
  const changed = () => view(store,faculty).attempts.find(t => t.studentId === student.me.id).changedSinceRun
  mutate(store,student,'run',work,outputs)
  assert.equal(changed(),false)
  mutate(store,student,'save',work)
  assert.equal(changed(),false)
  const revised = {...work,code:work.code+'\n// Solution'}
  mutate(store,student,'save',revised)
  assert.equal(changed(),true)
  mutate(store,student,'event',{...revised,type:'paste'})
  assert.equal(changed(),true)
  mutate(store,student,'submit',revised,outputs)
  assert.equal(changed(),false)
})

test('import validates the whole set. Exams require separate unpublished questions', () => {
  const {store,faculty} = setup()
  const count = store.problems.length
  assert.throws(() => mutate(store,faculty,'import',{problems:[store.problems[0],{bad:true}]}))
  assert.equal(store.problems.length,count)
  const exam = store.assignments.find(a => a.kind === 'exam')
  assert.throws(() => mutate(store,faculty,'post',{...exam,problemId:'unique'}))
  assert.throws(() => mutate(store,faculty,'post',{...exam,kind:'lab'}))
  const added = mutate(store,faculty,'import',{problems:[store.problems[0]]}).problems[0]
  mutate(store,faculty,'post',{...exam,problemId:added.id})
  assert.notEqual(added.id,'brackets')
})

test('exam gate, clock, server result, locked submission and feedback', () => {
  const {store,student,faculty} = setup()
  const exam = store.assignments.find(a=>a.kind === 'exam')
  const ctx = {...student,examReady:true}
  const work = {assignmentId:exam.id,code:'function solve() { return "ok" }'}
  const hidden = view(store,ctx).problems.find(q => q.id===exam.problemId)
  assert.equal(hidden.description,'')
  assert.deepEqual(hidden.tests,[])
  for(const action of ['start','run','event','save','submit']) {
    assert.throws(()=>mutate(store,student,action,work),/Safe Exam Browser/)
  }
  assert.throws(()=>runRequest(store,ctx,work),/Start/)
  mutate(store,ctx,'start',work)
  assert.ok(view(store,ctx).problems.find(q => q.id===exam.problemId).description.length)
  mutate(store,ctx,'event',{...work,type:'paste'})
  const {problem} = runRequest(store,ctx,work)
  const output = problem.tests.map(({expected}) => ({actual:expected}))
  const {attempts:[a],result} = mutate(store,ctx,'submit',work,output)
  assert.equal(result.verified,true)
  assert.equal(result.passed,problem.tests.length)
  assert.equal(a.events[1].type,'paste')
  assert.equal(a.status,'submitted')
  assert.equal(view(store,student).attempts[0].code,'')
  for(const action of ['save','run','event','submit','start']) {
    assert.throws(()=>mutate(store,ctx,action,work),/locked/)
  }
  const note = {attemptId:a.id,text:'Please explain the loop.'}
  assert.throws(()=>mutate(store,faculty,'comment',note),/after the deadline/)
  const after = Date.parse(exam.dueAt)
  mutate(store,{...faculty,now:after},'comment',note)
  mutate(store,{...ctx,now:after},'comment',{...note,text:'I compare each element.'})
  const feedback = view(store,{...ctx,now:after}).attempts[0]
  assert.equal(feedback.comments.length,2)
  assert.equal(feedback.code,'')
  assert.deepEqual(feedback.runs,[])
  const original = view(store,{...faculty,now:after}).attempts.find(t => t.id === a.id)
  assert.equal(original.code,work.code)
  assert.deepEqual(original.runs,[result])
})

test('Safe Exam Browser request hashes apply to the requested action and browser allowlist', () => {
  const url = '/api?action=submit'
  const env = {LAB_ORIGIN:'https://lab.internal', SEB_CONFIG_KEY:'a'.repeat(64),SEB_BROWSER_KEYS:'b'.repeat(64)}
  const headers = {'x-safeexambrowser-configkeyhash':digest(env.LAB_ORIGIN+url+env.SEB_CONFIG_KEY)}
  assert.equal(examReady({headers,url},env),false)
  headers['x-safeexambrowser-requesthash'] = digest(env.LAB_ORIGIN+url+env.SEB_BROWSER_KEYS)
  assert.equal(examReady({headers,url},env),true)
  assert.equal(examReady({headers,url:'/api?action=state'},env),false)
  assert.equal(examReady({headers,url},{...env,SEB_CONFIG_KEY:undefined}),false)
})

test('private mode rejects cloud deployment, untrusted database and public execution', async () => {
  const env = {LAB_ORIGIN:'https://lab.internal',MONGODB_URI:'mongodb://app:password@mongo:27017'}
  verifyCampus(env)
  assert.throws(()=>verifyCampus({...env,VERCEL:'1'}))
  assert.throws(()=>verifyCampus({...env,MONGODB_URI:'mongodb://public.example.com:27017'}))
  assert.throws(()=>verifyCampus({...env,LAB_ORIGIN:'http://lab.internal'}))
  await assert.rejects(()=>judge({}, {JUDGE0_URL:'https://public.example.com'}),/private/)
})

test('accounts authenticate without returning stored credentials', async () => {
  const {student} = setup()
  const password = crypto.randomUUID()
  const account = await provision({...student.me,password})
  assert.ok(!('password' in account))
  assert.deepEqual(await authenticate(account,password),student.me)
  await assert.rejects(()=>authenticate(account,'incorrect'))
  await assert.rejects(()=>authenticate({...account,disabled:true},password))
})

test('QuickJS cases are isolated, bounded and have no host bindings', async () => {
  const engine = await getQuickJS()
  const {store} = setup()
  const tests = store.problems[0].tests
  const results = evaluate(engine,store.attempts[0].code,tests)
  assert.deepEqual(results.map(r=>r.actual),tests.map(t=>t.expected))
  const probe = evaluate(engine,
    'function solve(){ globalThis.n=(globalThis.n||0)+1; return [n,typeof process,typeof fetch,typeof document].join() }', tests)
  assert.ok(probe.every(o=>o.actual==='1,undefined,undefined,undefined'))
  assert.match(evaluate(engine,'function solve(){ while(true){} }',[tests[0]])[0].error,/interrupt/i)
})

test('hidden campus tests stay private across runs, browser events and feedback', () => {
  const {store,faculty,student} = setup()
  const cases = [{input:'example',expected:'public'}, {input:'secret-input',expected:'secret-output',hidden:true}]
  const imported = {problems:[{...store.problems[0],tests:cases}]}
  assert.throws(()=>mutate(store,{...faculty,mode:'demo'},'import',imported), /campus/)
  const {problems:[p]} = mutate(store,faculty,'import',imported)
  const {assignments:[a]} = mutate(store,faculty,'post',{...store.assignments[0],problemId:p.id})
  const work = {assignmentId:a.id,code:'function solve(input){ return input }'}
  assert.equal(runRequest(store,student,work).problem.tests[1].input,'secret-input')
  const outputs = [{actual:'public'},{error:'secret-error'}]
  const {result} = mutate(store,student,'run',work,outputs)
  assert.equal(result.passed,1)
  assert.ok(!JSON.stringify(result).includes('secret-'))
  mutate(store,student,'event',{...work,type:'copy'})
  mutate(store,student,'submit',work,outputs)
  assert.ok(!JSON.stringify(view(store,student)).includes('secret-'))
  const record = view(store,faculty).attempts.find(t => t.assignmentId===a.id)
  for (const run of record.runs) {
    assert.equal(run.cases[1].input,'secret-input')
    assert.equal(run.cases[1].expected,'secret-output')
    assert.equal(run.cases[1].actual,'secret-error')
  }
})
