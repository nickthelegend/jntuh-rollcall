import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { seed } from '../server/demo.js'
import { mutate, view } from '../server/domain.js'

const load = name => JSON.parse(readFileSync(new URL('../examples/'+name+'.json',import.meta.url),'utf8'))
const js = load('r22-cs306pc')
const c = load('r22-cs306pc-c')
const now = Date.parse('2026-01-01T12:00:00Z')
const day = 86400000

test('both sample packs import, publish and rotate daily in order', () => {
  for (const [mode,pack] of [['demo',js],['campus',c]]) {
    const store = seed(now)
    const ctx = {me:store.users[1],mode,now,examReady:false}
    if (mode === 'demo') assert.throws(()=>mutate(store,ctx,'import',c))
    const {problems} = mutate(store,ctx,'import',pack)
    assert.equal(problems.length,6)
    const problemIds = problems.map(p=>p.id)
    mutate(store,ctx,'post',{kind:'practice',problemId:problemIds[0],problemIds,section:ctx.me.section,
      opensAt:new Date(now).toISOString(),dueAt:new Date(now+7*day).toISOString()})
    for (let i=0;i<7;i++) {
      const state = view(store,{...ctx,now:now+i*day,me:store.users[0]})
      assert.equal(state.assignments[0].problemId,problemIds[i%6])
      assert.equal(state.assignments[0].title,pack.problems[i%6].title)
    }
  }
})

test('both packs share the same expected outputs, verified independently', () => {
  const solve = [
    ([ids,[remove,add]]) => {
      const i = ids.indexOf(remove)
      if (i!==-1) ids.splice(i,1)
      return [...ids,add].join(' ')
    },
    ([commands]) => {
      const stack = []
      for (const i of commands) i ? stack.push(i) : stack.pop()
      return String(stack.at(-1) || 'EMPTY')
    },
    ([[k],commands]) => {
      const queue = []
      for (const i of commands) i ? queue.length<k && queue.push(i) : queue.shift()
      return queue.join(' ') || 'EMPTY'
    },
    rows => rows.flat().sort((a,b)=>a-b).join(' '),
    ([keys]) => {
      function visit([root,...rest]) {
        return root === undefined ? [] : [root,...visit(rest.filter(k=>k<root)),...visit(rest.filter(k=>k>root))]
      }
      return visit(keys).join(' ')
    },
    ([[n],scores]) => String(scores.sort((a,b)=>b-a)[n-1])
  ]
  js.problems.forEach(({tests},i)=>{
    assert.deepEqual(tests,c.problems[i].tests)
    for(const {input,expected} of tests) {
      const rows = input.split('\n').map(line=>line.split(' ').map(Number))
      assert.equal(solve[i](rows),expected)
    }
  })
})
