import test from 'node:test'
import assert from 'node:assert/strict'
import { load } from 'cheerio'
import { soloListing } from '../netlify/server/opentable.mjs'
import { create, venue, getView, seatTerms } from '../netlify/server/meal.mjs'
import { restaurant, findTables } from '../netlify/server/tables.mjs'
import { publicInventory, stringAvailability } from '../netlify/server/string-tables.mjs'
import { applyLookup, lookup, previewBooking, reserve } from '../netlify/server/bilt.mjs'
import { discoverTerms } from '../netlify/server/string.mjs'
import { applyTerms } from '../netlify/server/recovery.mjs'

const plan = { date:'2099-12-13', time:1170, count:1, name:'Host', area:'Manhattan, NY', start:1110, end:1230 }
const branch = permit => venue({id:'nyc-'+permit})
const merchant = (name, street, city='New York') => ({
  merchant_catalog_id:'target', markdown_link:'['+name+'](https://example.test)',
  address:{street,city},
})
// December 13 audit. Two searches only found the branch under an alternate name.
const cases = [
  ['50000641','American Cut','363 Greenwich St'],
  ['50052956','City Vineyard & Wine Garden at Pier 26','233 West St'],
  ['41180080',"Wolfgang's Steakhouse - Tribeca",'409 Greenwich Street'],
  ['41476127','Terroir','24 Harrison St',true],
  ['50122580','ARTESANO','90 Chambers St'],
  ['50121315','Casa Carmen - Tribeca','114 Franklin St'],
  ['50118800','File Gumbo Bar','275 Church St'],
  ['50119865','Fonda Tribeca','139 Duane St'],
  ['50142482','Paros','211 W Broadway'],
  ['50147506','Beefbar New York','105 Hudson St'],
  ['50150948','Forgione','30 Hudson Street'],
  ['50174240','Nonna Dora Tribeca','200 Church St'],
  ['41001192','Antique Garage Soho','41 Mercer St'],
  ['50062378',null,'128 W Houston St'],
  ['50044208','Altro Paradiso','234 Spring St',true],
]
const tool = (purpose,name,...fields) => ({purpose,name,inputSchema:{
  properties:Object.fromEntries(fields.map(k=>[k,{}])),required:fields,
}})
const tools = [
  tool('search','get_restaurant_by_name','name','location_name','result_limit'),
  tool('availability','get_reservation_availability','merchant_catalog_id','party_size','start_time','end_time'),
]
for (const [permit,label,street,retry] of cases) {
  const place = branch(permit)
  test('Bilt branch lookup · '+place.name, async () => {
    const searches = [], reads = []
    const member = {tools,async read(name,args) {
      if (name === tools[0].name) {
        searches.push(args.name)
        const rows = !label || (retry && args.name !== label) ? [] : [
          {...merchant(place.name,'123 Wrong Ave'),merchant_catalog_id:'other'},
          merchant(label,street),
        ]
        return {data:{merchants:rows}}
      }
      reads.push([args.merchant_catalog_id,args.party_size])
      return {slots:[]}
    }}
    const found = await findTables(member,plan,place)
    assert.equal(found?.match.id,label ? 'target' : undefined)
    assert.deepEqual(searches,retry ? [place.name,label] : [place.name])
    assert.deepEqual(reads,label ? [['target',1]] : [])
    if (label) {
      assert.equal(restaurant(merchant(label,street,'Chicago'),place),undefined)
      assert.equal(restaurant(merchant(label,'55 Broadway'),place),undefined)
      assert.equal(restaurant(merchant(label+' Lounge',street),place),undefined)
    }
  })
}

test('branch aliases cannot cross permits, override another branch or settle conflicting catalog IDs', () => {
  const p = branch('50119865'), row = merchant('Fonda Tribeca','139 Duane St')
  assert.equal(restaurant(row,{...p,id:'unreviewed'}),undefined)
  assert.equal(restaurant(row,{...p,name:'Another restaurant'}),undefined)
  assert.equal(restaurant(merchant('Fonda Chelsea','139 Duane St'),p),undefined)
  assert.equal(restaurant([row,{...merchant('Fonda','139 Duane St'),merchant_catalog_id:'other'}],p),undefined)
})

const fonda = ['50119865','Fonda - Tribeca','139 Duane St','fonda-tribeca-new-york-2']
const garage = ['41001192','Antique Garage Soho','41 Mercer St','antique-garage-soho-new-york']
const urlFor = slug => 'https://www.opentable.com/r/'+slug
function page([,name,streetAddress,slug], time='7:30 PM') {
  const data = {'@type':'Restaurant',name,acceptsReservations:urlFor(slug),
    address:{streetAddress,addressLocality:'New York',addressRegion:'NY',addressCountry:'US'}}
  const slot = time
    ? `<a role="button" aria-label="Reserve table at ${name} at ${time} on December 13, for a party of 1">${time}</a>`
    : `Unfortunately, your party is too small to make an online reservation at ${name}. We recommend contacting the restaurant directly.`
  return `<script type="application/ld+json">${JSON.stringify(data)}</script>
    <div data-test="restaurant-description">Dinner served daily.</div>
    <div data-test="bookable-cta-container">
      <div id="restaurantProfileDtpDayPicker-label">Dec 13, 2099</div>
      <select id="restaurantProfileDtpPartySizePicker"><option value="1" selected>1 person</option></select>
      <div data-test="time-slots">${slot}</div>
    </div>`
}

for (const entry of [fonda,garage,
  ['41293936','Momofuku Noodle Bar - East Village','171 1st Ave.','momofuku-noodle-bar-east-village-new-york-2'],
  ['50112523','Taishoken NY - Ramen and Dipping Ramen Bar','92 2nd Ave','taishoken-ny-ramen-and-dipping-ramen-bar-new-york'],
  ['50144859','SAPPEISAN','240 W 14th St','sappeisan-new-york'],
  ['40624607','Frank Restaurant','88 Second Avenue','frank-restaurant-new-york',null],
  ['40862111',"Lil' Frankie's",'19 First Avenue','lil-frankies-new-york',null],
  ['50121315','Casa Carmen - Tribeca','114 Franklin St','casa-carmen-tribeca-new-york'],
  ['50174240',"Nonna Dora's Tribeca",'200 Church St','nonna-doras-tribeca-new-york'],
  ['50044208','Altro Paradiso','234 Spring St','altro-paradiso','8:45 PM'],
  ['50000641','American Cut Steakhouse','363 Greenwich St','american-cut-steakhouse',null],
  ['50134981','Song E Napule - West Village NYC','132 W Houston St','song-e-napule-west-village-nyc-new-york',null],
  ['50179335','Golden Steer Steakhouse NYC','1 5th Ave','golden-steer-steakhouse-nyc-new-york',null],
]) {
  const [permit,name,,slug,time] = entry
  test('String checks the branch and its own controls · '+name, () => {
    const read = html => publicInventory(html,slug,branch(permit),plan,{start:1050,end:1290})
    const html = page(entry,time)
    assert.deepEqual(read(html),time === null ? {times:[],partySizeIssue:'small'} : {times:[time ? 1245 : 1170]})
    for (const [from,to] of [[entry[2],'999 Other St'],['New York','Chicago'],['Dec 13','Dec 14'],
        ['value="1"','value="2"'],['time-slots','other'],[slug,'other-branch'],[name,name+' West']])
      assert.deepEqual(read(html.replaceAll(from,to)),{times:[]},from)
    assert.deepEqual(read(html.replace('at '+name,'at Another Restaurant')),{times:[]})
  })
}

test('String skips a wrong address once and stops at a verified branch, even without seats', async t => {
  const place = branch('41180080')
  const requested = []
  const entry = ['41180080',"Wolfgang's Steakhouse - Tribeca",'409 Greenwich St','tribeca']
  let time
  t.mock.method(globalThis,'fetch',async (endpoint,options) => {
    if (endpoint.endsWith('/search')) return Response.json({results:[
      {url:'https://example.org/r/other'},...['wrong','wrong','unrelated','tribeca','third'].map(slug=>({url:urlFor(slug)}))]})
    const slug = new URL(JSON.parse(options.body).url).pathname.split('/').at(-1)
    requested.push(slug)
    return new Response(slug === 'wrong' ? page([entry[0],entry[1],'1359 Broadway',slug]) : page(entry,time))
  })
  assert.deepEqual((await stringAvailability(plan,place))?.times,[1170])
  assert.deepEqual(requested,['wrong','tribeca'])
  requested.length = 0
  time = null
  assert.equal((await stringAvailability(plan,place))?.partySizeIssue,'small')
  assert.deepEqual(requested,['wrong','tribeca'])
})

function policyPages(t,entry,body=page(entry)) {
  const original = process.env.STRING_API_KEY
  process.env.STRING_API_KEY = 'test'
  t.after(() => {
    if (original == null) delete process.env.STRING_API_KEY
    else process.env.STRING_API_KEY = original
  })
  t.mock.method(globalThis,'fetch',async (endpoint,options) => {
    const q = JSON.parse(options.body)
    if (endpoint.endsWith('/search')) return Response.json({results:[]})
    if (q.url !== urlFor(entry[3])) return new Response('',{status:404})
    return new Response(body,{headers:{'x-status-code':'200','x-final-url':q.url,'content-type':'text/html'}})
  })
}

function demoMember([permit,name,street]) {
  const booking = tool('booking','make_reservation','platform','party_size','reservation_date',
    'reservation_time','merchant_catalog_id','type_id','reservation_attribute')
  booking.inputSchema.required = ['platform','party_size','reservation_date','reservation_time']
  const slot = {time:'7:30 PM',raw_time:'19:30:00',raw_date:plan.date,platform:'open_table',
    type_id:'dinner',reservation_attributes:permit===fonda[0]?['indoor','bar']:['indoor']}
  const rows = [slot]
  if (permit===garage[0]) rows.push({...slot,platform:'resy',booking_url:'https://resy.com/'})
  return {tools,booking,slot,sent:[],async read(action) {
    if (action===tools[0].name) return {data:{merchants:[merchant(name,street)]}}
    return {data:{has_availability:true,available_reservations:rows,platform_info:{
      open_table:{booking_method:'api'},resy:{booking_method:'redirect'}}}}
  },async reserve(args) {
    this.sent.push(args)
    return {success:true,data:{reservation_id:'test-only'}}
  }}
}

for (const entry of [fonda,garage]) {
  test('one diner can finish in-app on independent inventory and solo evidence · '+entry[1],async t=>{
    policyPages(t,entry)
    const m = create({...plan,places:[branch(entry[0])]},'host')
    const p=m.places[0], member=demoMember(entry), token='review-'+p.id
    p.termsData=await discoverTerms(p)
    assert.ok(p.termsData?.sources.some(s=>s.url===urlFor(entry[3])))
    const old={termsData:{...p.termsData,checkedAt:Date.now()-10000,rules:[{type:'minimum',value:90}]}}
    assert.equal(applyTerms(old,p.termsData),false)
    assert.equal(old.termsData.rules[0].value,90)
    assert.equal(!!seatTerms(m,p,1170).uncertain,false)
    assert.equal(seatTerms(m,p,1170,[{},{}]).uncertain,true)
    assert.equal(seatTerms(m,p,1170,[{budget:75}]).uncertain,true)
    applyLookup(m,await lookup(member,m,p.id))
    assert.equal(getView(m,'host').open[0].time,1170)
    const review={pid:p.id,time:1170,rev:m.rev}
    const first=await previewBooking(member,token,m,review)
    assert.deepEqual(first.seats,member.slot.reservation_attributes)
    member.slot.requires_credit_card=true
    const submit = ticket => reserve(member,token,m,{ticket,seat:'indoor',confirmed:true},async()=>{})
    await assert.rejects(submit(first.ticket))
    assert.equal(member.sent.length,0)
    delete member.slot.requires_credit_card
    await submit((await previewBooking(member,token,m,review)).ticket)
    assert.equal(member.sent.length,1)
    assert.equal(member.sent[0].merchant_catalog_id,'target')
    assert.equal(member.sent[0].party_size,1)
    assert.equal(member.sent[0].reservation_time,'19:30:00')
    assert.equal(m.booked.source,'Bilt')
  })
}

test('solo evidence requires the reviewed page, live form and no contrary booking terms', () => {
  const p=branch(fonda[0]), url=urlFor(fonda[3]), html=page(fonda)
  const read = (text,place=p,source=url)=>soloListing(load(text),place,source)
  assert.ok(read(html))
  assert.ok(read(html.replace('Dinner served daily.', 'We recommend that parties of 6 or more share the tasting menu.')))
  assert.equal(read(html,{...p,id:'unknown'}),undefined)
  assert.equal(read(html,p,urlFor('other')),undefined)
  assert.equal(read(html+html),undefined)
  for (const [from,to] of [['139 Duane','140 Duane'],['New York','Boston'],['1 person','1 child'],
      ['<select','<select hidden'],['<option','<option disabled'],['value="1"','value="2"'],
      ['restaurant-description','review'],['bookable-cta-container','recommendation'],
      ['Dinner served daily.','A deposit is required.'],['Dinner served daily.','Two person minimum.'],
      ['Dinner served daily.','A credit card is required.'],['Dinner served daily.','No solo bookings.']])
    assert.equal(read(html.replaceAll(from,to)),undefined,to)
  assert.equal(read(page(fonda,null)),undefined)
  assert.equal(read(html.replace('Dinner served daily.', 'We accept reservations for parties of two or more.')),undefined)
})

test('a solo page cannot override a closed day, a larger party, or stale terms',async t=>{
  const entry=['41651810','Ribalta','48 E 12th St','ribalta-new-york']
  policyPages(t,entry)
  const m=create({...plan,places:[branch(entry[0])]},'host'),p=m.places[0]
  p.termsData=await discoverTerms(p)
  assert.ok(p.termsData)
  assert.equal(!!seatTerms(m,p,1170).uncertain,false)
  p.termsData.rules.push({type:'closed',value:true})
  assert.ok(seatTerms(m,p,1170).problem)
  p.termsData.checkedAt-=86400000
  assert.ok(seatTerms(m,p,1170).uncertain)
})

test('live audit branches match across ordinal streets, abbreviations and provider labels', () => {
  for (const [id,name,address] of [
    ['nyc-50103692','NAKAJI','48 Bowery'],
    ['nyc-50169382','Lei','15-17 Doyers St'],
    ['nyc-50056552','Hanoi House','119 St Marks Pl'],
    ['nyc-50099434','Nowon East Village','507 E 6th St'],
    ['nyc-50112523','Taishoken NY - Ramen and Dipping Ramen Bar','92 2nd Ave'],
    ['nyc-40379628','Hasaki','210 E 9th St'],
    ['nyc-40799384','La Palapa','77 Saint Marks Pl'],
    ['nyc-50144859','SAPPEISAN','240 W 14th St'],
    ['nyc-41293936','Momofuku Noodle Bar - East Village','171 1st Ave.'],
    ['featured-bobo','Bobo Restaurant','181 West 10th Street'],
    ['nyc-50177568','La Mercerie at The Guild','53 Howard St'],
    ['nyc-50157491','Manuela NYC','130 Prince St'],
    ['nyc-50059594','Piccola Cucina Estiatorio','75 Thompson St'],
    ['nyc-50191954',"Straker's NYC",'59 Grand St'],
    ['nyc-41383548','Boqueria Soho','171 Spring St'],
    ['nyc-41651810','Ribalta','48 E 12th St'],
    ['nyc-41629811','Strip House','13 E 12th St'],
    ['nyc-50102706','Top Thai Vintage','55 Carmine St'],
    ['nyc-50122701','Shmoné','61 W 8th St'],
    ['nyc-41452375','Ofrenda','113 7th Ave S'],
    ['nyc-50176258','Babbo Ristorante','110 Waverly Place'],
    ['nyc-50059464','American Bar - New York','33 Greenwich Ave'],
    ['nyc-50094566',"Denino's Greenwich Village",'93 Macdougal St'],
    ['nyc-50076526','Morandi','211 Waverly Pl'],
    ['nyc-50096047','Nami Nori West Village','33 Carmine St'],
    ['nyc-50155980','Bridges','9 Chatham Sq'],
    ['nyc-50011908','Original Buddha Bodai','5 Mott St'],
  ]) {
    const place=venue({id})
    assert.equal(restaurant(merchant(name,address),place)?.id,'target',name)
    assert.equal(restaurant(merchant(name,address.replace(/^\d+/,'999')),place),undefined,name)
    assert.equal(restaurant(merchant(name,address,'Boston'),place),undefined,name)
  }
  assert.equal(restaurant(merchant('Ribalta','48 W 12th St'),branch('41651810')),undefined)
  assert.equal(restaurant(merchant('Strip House','13 E 11th St'),branch('41629811')),undefined)
  assert.equal(restaurant(merchant('Ofrenda','113 7th Ave'),branch('41452375')),undefined)
  assert.equal(restaurant(merchant('Nami Nori - Williamsburg','236 North 12th Street'),branch('50096047')),undefined)
  assert.equal(restaurant(merchant('Example','11 12th Street'),{name:'Example',address:'111 2nd St, New York'}),undefined)
  assert.equal(restaurant(merchant('Nakaji','48B Bowery'),branch('50103692')),undefined)
  assert.equal(restaurant(merchant('Lei','17 Doyers Street'),branch('50169382')),undefined)
  assert.equal(restaurant(merchant('Lei','15-17 Doyers Street'),{...branch('50169382'),id:'other'}),undefined)
  assert.equal(restaurant(merchant('Graciela','81 Greenwich Ave'),branch('50184471')),undefined)
  assert.equal(restaurant(merchant('Nowon Bushwick','436 Jefferson St'),branch('50099434')),undefined)
  assert.equal(restaurant(merchant('Momofuku Noodle Bar - Uptown','10 Columbus Cir'),branch('41293936')),undefined)
  assert.equal(restaurant(merchant('La Palapa','77 Saint Marks St'),branch('40799384')),undefined)
  assert.equal(restaurant(merchant('Lei','15-19 Doyers St'),branch('50169382')),undefined)
})

test('legacy OpenTable paths must match the pinned URL and street',async t=>{
  const p=branch('41436874')
  const url='https://www.opentable.com/the-crosby-bar'
  const html=page(['41436874','The Crosby Bar','79 Crosby St','test']).replace(urlFor('test'),url)
  assert.deepEqual(publicInventory(html,url,p,plan,plan).times,[1170])
  assert.deepEqual(publicInventory(html.replace(url,url+'-other'),url,p,plan,plan).times,[])
  assert.deepEqual(publicInventory(html.replace('79 Crosby','80 Crosby'),url,p,plan,plan).times,[])
  const calls=[]
  t.mock.method(globalThis,'fetch',async (_,options)=>{
    calls.push(JSON.parse(options.body).url)
    return new Response(html)
  })
  assert.deepEqual((await stringAvailability(plan,p))?.times,[1170])
  assert.deepEqual(calls,[url+'?dateTime=2099-12-13T19%3A30%3A00&covers=1'])
})

test('Bobo near times with Resy redirects never turn into an exact bookable table',async()=>{
  const p=venue({id:'featured-bobo'})
  const m=create({...plan,places:[p]},'host')
  const member={tools,async read(action){
    if(action===tools[0].name) return {data:{merchants:[merchant('Bobo Restaurant','181 West 10th Street')]}}
    return {data:{has_availability:true,platform_info:{resy:{booking_method:'redirect'}},
      available_reservations:[['6:30 PM','18:30:00'],['8:30 PM','20:30:00'],['8:45 PM','20:45:00']]
        .map(([time,raw_time])=>({time,raw_time,raw_date:plan.date,platform:'resy',booking_url:'https://resy.com/'}))}}
  }}
  const data=await lookup(member,m,p.id)
  assert.deepEqual(data.times,[1110,1230,1245])
  applyLookup(m,data)
  const view=getView(m,'host')
  assert.equal(view.statuses[p.id],'unsupported')
  assert.deepEqual(view.open,[])
  await assert.rejects(previewBooking(member,'bobo',m,{pid:p.id,time:1170,rev:m.rev}))
})

test('an alternate search cannot hide conflicting Bilt IDs',async()=>{
  const p=branch('50119865')
  const member={tools,async read(action,args){
    assert.equal(action,tools[0].name)
    const row=merchant('Fonda Tribeca','139 Duane St')
    if(args.name!==p.name) return {merchants:[row]}
    return {merchants:[row,{...row,merchant_catalog_id:'other'}]}
  }}
  assert.equal(await findTables(member,plan,p),undefined)
})

test('a verified off-network branch never contributes a suggested seat or triggers an unrelated retry',async t=>{
  const p=venue({id:'featured-bobo'})
  const url=urlFor('bobo-restaurant-new-york')
  const html=page([null,'Bobo Restaurant','181 West 10th Street','bobo-restaurant-new-york'])
    .replace('"acceptsReservations":','"acceptsReservations":false,"@id":')
  const calls=[]
  t.mock.method(globalThis,'fetch',async (endpoint,options)=>{
    if(endpoint.endsWith('/search'))return Response.json({results:[{url},{url:urlFor('bobo-other')}]})
    calls.push(JSON.parse(options.body).url)
    return new Response(html)
  })
  assert.equal(await stringAvailability(plan,p),undefined)
  assert.equal(calls.length,1)
  assert.ok(calls[0].startsWith(url+'?'))
})

test('String accepts only the exact reviewed long booking path, preserving the public URL guard',async t=>{
  const entry=['41293936','Momofuku Noodle Bar - East Village','171 1st Ave.','momofuku-noodle-bar-east-village-new-york-2']
  const p=branch(entry[0]), url=urlFor(entry[3])
  const html=page(entry)
  let destination=url
  t.mock.method(globalThis,'fetch',async ()=>new Response(html,{headers:{
    'x-status-code':'200','content-type':'text/html','x-final-url':destination,
  }}))
  assert.deepEqual((await stringAvailability(plan,p))?.times,[1170])
  for (destination of [
    url+'-different',url.replace('www.','other.'),url.replace('www.','user@www.'),
    url.replace('https:', 'http:'),urlFor('taishoken-ny-ramen-and-dipping-ramen-bar-new-york'),
    urlFor('a'.repeat(48)),
  ]) await assert.rejects(stringAvailability(plan,p),/Unavailable/)
})

test('a verified long booking URL can supply current policy evidence for its own branch',async t=>{
  const entry=['50112523','Taishoken NY - Ramen and Dipping Ramen Bar','92 2nd Ave','taishoken-ny-ramen-and-dipping-ramen-bar-new-york']
  policyPages(t,entry)
  const terms=await discoverTerms(branch(entry[0]))
  assert.ok(terms?.soloForm)
  assert.equal(terms.rules[0].from,2)
})
