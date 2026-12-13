import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { Server } from 'node:http'
import { oldAccountStore, signIn } from '../netlify/server/accounts.mjs'
import { create, id } from '../netlify/server/meal.mjs'

test('linking an old username preserves sessions and meals, and cannot overwrite another login', async t => {
  const root = process.cwd()
  const dir = await mkdtemp(join(tmpdir(),'mealtime-login-'))
  process.chdir(dir)
  t.after(async () => {
    process.chdir(root)
    await rm(dir,{recursive:true,force:true})
  })
  process.env.MEAL_LOCAL = '1'
  delete process.env.STRING_API_KEY
  let handler
  t.mock.method(Server.prototype,'listen',function () {
    handler = this.listeners('request')[0]
    return this
  })
  await import('../netlify/server/index.mjs')
  await mkdir('.data')
  const password = id()
  const old = await signIn({action:'signup',email:'placeholder@example.org',password})
  const account = old.account
  account.username = 'Sam_123'
  account.profile.name = 'Sam'
  const meal = create({name:'Sam', area:'Tribeca',date:'2099-12-20',start:1080,time:1140,end:1200},account.key)
  account.meals = [meal.id]
  const store = oldAccountStore(account.username)
  const original = 'mealSession='+store.slice(8)+'.'+old.token
  await writeFile('.data/'+store,JSON.stringify(account))
  await writeFile('.data/'+meal.id,JSON.stringify(meal))
  async function call(action,details={},cookie='') {
    const req = Object.assign(Readable.from([Buffer.from(JSON.stringify({action,...details}))]),{
      url:'/api',method:'POST',socket:{remoteAddress:'127.0.0.1'},
      headers:{'content-type':'application/json',cookie},
    })
    const res = {statusCode:200,setHeader(k,v){if(k==='Set-Cookie')this.cookie=v.split(';')[0]},
      writeHead(code){this.statusCode=code;return this},end(value){this.body=JSON.parse(value)}}
    await handler(req,res)
    return res
  }
  const email = 'sam+test@example.org'
  const link = {oldUsername:'sAM_123',email,password}
  const occupied = {email:'other@example.org',password:id()}
  assert.equal((await call('session',{},original)).body.account.needsEmail,true)
  assert.equal((await call('signup',occupied)).statusCode,200)
  assert.equal((await call('signin',{username:account.username,password})).statusCode,400)
  assert.equal((await call('linkEmail',{...link,password:id()})).statusCode,400)
  assert.equal((await call('linkEmail',{...link,email:occupied.email})).statusCode,400)
  assert.equal((await call('signin',{email,password})).statusCode,400)
  for (let i=0;i<2;i++) {
    const linked = await call('linkEmail',link)
    assert.equal(linked.body.linked,true)
    assert.equal(linked.cookie,undefined)
  }
  assert.equal((await call('linkEmail',{...link,email:'new@example.org'})).statusCode,400)
  assert.equal((await call('signup',{email,password})).statusCode,400)
  assert.equal((await call('signin',{email,password:id()})).statusCode,400)
  const login = await call('signin',{email:email.toUpperCase(),password})
  assert.equal(login.statusCode,200)
  assert.ok(login.cookie)
  for (const cookie of [original,login.cookie]) {
    const {body} = await call('session',{},cookie)
    assert.equal(body.account.needsEmail,undefined)
    assert.equal(body.account.name,'Sam')
    assert.equal(body.meals[0].id,meal.id)
    assert.equal(body.meals[0].host,true)
    assert.ok(!JSON.stringify(body).includes(email))
  }
  assert.equal((await call('signin',occupied)).statusCode,200)
})
