import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { mkdir } from 'node:fs/promises'

const url = process.env.LAB_URL || 'http://localhost:5182'
const dir = process.env.SHOTS
if (dir) await mkdir(dir, { recursive: true })
const browser = await chromium.launch({ channel: 'chrome' }).catch(() => chromium.launch())
const errors = []
async function test(width) {
  const mobile = width < 800
  const page = await browser.newPage({
    viewport: { width, height: mobile ? 844 : 900 },
    deviceScaleFactor: 2,
    isMobile: mobile, hasTouch: mobile,
    reducedMotion: 'reduce',
  })
  page.setDefaultTimeout(10000)
  page.on('pageerror', error => errors.push(error.message))
  page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()) })
  const shot = async name => {
    await page.evaluate(() => document.fonts.ready)
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, name + ' overflow')
    if (dir) await page.screenshot({ path: dir + '/' + name + '-' + width + '.png' })
  }
  const button = name => page.getByRole('button', { name, exact: true }).first()
  const click = name => button(name).click()
  const see = text => page.getByText(text, { exact: true }).first().waitFor()
  const role = async name => {
    await click('Account and roles')
    await page.locator('.popup button').filter({ hasText: name }).click()
  }
  try {
    await page.goto(url)
    await see('Demo')
    await page.getByText('Saved', {exact:true}).waitFor({ state: 'attached' })
    await shot('workspace')
    if (mobile) await click('Code')
    await shot('code')
    await click('Run')
    await see('2/5 passed')
    await shot('run')
    if (mobile) await click('Code')
    const code = page.locator('.cm-content')
    await code.click()
    await page.keyboard.press('ControlOrMeta+a')
    await page.keyboard.insertText("function solve(input) {\n  const stack = [];\n  const pairs = { ')': '(', ']': '[', '}': '{' };\n  for (const ch of input) {\n    if (!pairs[ch]) stack.push(ch);\n    else if (stack.pop() !== pairs[ch]) return 'NO';\n  }\n  return stack.length ? 'NO' : 'YES';\n}")
    await page.getByText('Rerun needed', {exact:true}).waitFor({ state:'attached' })
    await click('Run')
    await see('5/5 passed')
    await click('Submit')
    await shot('confirm')
    await click('Confirm submission')
    await page.getByText('Locked', {exact:true}).waitFor({ state: 'attached' })
    await shot('submitted')
    await role('faculty')
    await see('Lab monitor')
    await shot('monitor')
    assert.equal(await page.locator('.filters button').evaluateAll(els => els.some(el => el.scrollWidth > el.clientWidth + 1)), false)
    await page.locator('.record.student').filter({ hasText: 'Ananya Reddy' }).click()
    await shot('review')
    await click('Runs')
    await page.locator('summary').first().waitFor()
    await click('Events')
    await shot('events')
    await click('Feedback')
    await page.getByLabel('Comment', { exact: true }).fill('Correct nesting and early exit.')
    await click('Send')
    await see('Correct nesting and early exit.')
    await click('Close')
    await role('student')
    await page.getByText('Locked', {exact:true}).waitFor({ state: 'attached' })
    await click('Feedback')
    await see('Correct nesting and early exit.')
    await shot('feedback')
    await click('Assignments')
    await shot('assignments')
    await click('Exams')
    await page.locator('.record.assignment').first().click()
    await shot('exam')
    await click('Accept and start exam')
    await page.locator('.policy').waitFor({state:'attached'})
    if (mobile) await click('Code')
    await page.locator('.cm-content').click()
    await page.keyboard.press('ControlOrMeta+a')
    await page.getByRole('alert').waitFor()
    await click('Submit')
    await click('Confirm submission')
    if (mobile) await click('Code')
    await page.getByText('Locked', {exact:true}).waitFor({ state: 'attached' })
    await role('coordinator')
    await click('Problems')
    await shot('bank')
    await click('Import')
    await click('Load JavaScript pack')
    await page.waitForFunction(() => document.querySelector('textarea').value.includes('Reading list repair'))
    await shot('import')
    await click('Import problems')
    await see('Imported 6 problems.')
    await see('Reading list repair')
    await page.locator('.record.bank').filter({ hasText:'Reading list repair' }).click()
    await click('Assign problem')
    await page.getByLabel('Type', {exact: true}).selectOption('practice')
    const section = page.locator('select[name=section]')
    await section.selectOption('CSE AIML')
    await see('No students enrolled in CSE AIML')
    assert.equal(await button('Post assignment').isDisabled(), true)
    await page.getByLabel('Post before students enrol').check()
    assert.equal(await button('Post assignment').isEnabled(), true)
    await section.selectOption('CSE Regular')
    await see('12 students in CSE Regular')
    await page.locator('fieldset input[type=checkbox]').first().check()
    await page.locator('input[name=title]').fill('Data structures rotation')
    await shot('post')
    await click('Post assignment')
    await see('Assignment posted.')
    await page.waitForFunction(() => {
      const receipt = document.querySelector('.post-receipt')?.getBoundingClientRect()
      return receipt && receipt.top >= 0 && receipt.bottom <= innerHeight
    })
    await click('View assignment')
    await see('Lab monitor')
    assert.equal(await page.locator('.picked-assignment strong').innerText(), 'Data structures rotation')
    await click('Assignments')
    await see('Data structures rotation')
    await role('student')
    await click('Assignments')
    await page.locator('.record.assignment').filter({ hasText:'Data structures rotation' }).click()
    await see('Reading list repair')
    console.log('Passed student, staff and coordinator workflows at ' + width + 'px')
  } catch (error) {
    console.error(errors, (await page.locator('body').innerText()).slice(0, 2000))
    throw error
  } finally {
    await page.close()
  }
}
try {
  for (const width of [1440, 390]) await test(width)
  assert.deepEqual(errors, [])
} finally { await browser.close() }
