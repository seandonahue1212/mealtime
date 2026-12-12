from reportlab.pdfgen.canvas import Canvas
from reportlab.pdfbase import pdfmetrics as fm
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.lib.colors import HexColor as color
from math import pi,cos,sin
for name,src in [('Main','Arial'),('Bold','Arial Bold'),('Display','Georgia'),('It','Georgia Italic')]:
 fm.registerFont(TTFont(name,'/System/Library/Fonts/Supplemental/'+src+'.ttf'))
c=Canvas('output/pdf/Mealtime.pdf', pagesize=(612,792))
c.setTitle('Mealtime | Group dinner planning')
c.setAuthor('Mealtime')
ink='#201D20'; accent='#C5263C'; muted='#605B60'; cream='#FFFFFF'; line='#E7E4E5'; pale='#FFFFFF'; white='#FFFFFF'
def rect(x,t,w,h,col):
 c.setFillColor(color(col)); c.rect(x,792-t-h,w,h,stroke=0,fill=1)
def label(x,y,s,font='Main',size=11,col=ink,right=False):
 c.setFillColor(color(col)); c.setFont(font,size)
 (c.drawRightString if right else c.drawString)(x,792-y,s)
def rule(y,x=38,end=574,col=line):
 c.setStrokeColor(color(col)); c.setLineWidth(.62); c.line(x,792-y,end,792-y)
def wrap(x,y,s,width,sz=11,ld=14.6,col=ink,font='Main'):
 lines=['']
 for w in s.split():
  test=(lines[-1]+' '+w).strip()
  if fm.stringWidth(test,font,sz)>width: lines.append(w)
  else: lines[-1]=test
 for l in lines: label(x,y,l,font,sz,col); y+=ld
 return y
rect(0,0,612,792,cream)
label(38,33,'EEG/HACK    /    GROUP DINING', 'Bold',9,accent)
label(574,33,'mealtime-supper.netlify.app','Bold',9,muted,True)
c.linkURL('https://mealtime-supper.netlify.app/#demo',(370,752,574,780),relative=0,thickness=0)
rule(46)
label(36,104,'Mealtime','Display',56)
label(39,133,'One more friend joins. Does dinner still work?','It',17.2,accent)
wrap(39,158,'Mealtime helps friends pick a restaurant and time. When the group grows, it checks which tables fit and asks privately if a small shift would work.',355,11.7,15.9)

def oval(rx,ry,col,sw):
 c.setLineWidth(sw); c.setStrokeColor(color(col))
 c.ellipse(501-rx,792-126-ry,501+rx,792-126+ry,stroke=1,fill=0)
oval(75,58,ink,1.35)
oval(71,54,line,.75)
for i in range(6):
 a=i*pi/3
 c.saveState()
 c.translate(501+56*cos(a),792-126+40*sin(a))
 c.rotate(i*60+90)
 c.setLineWidth(.9); c.setStrokeColor(color(ink))
 c.circle(0,0,8.4,stroke=1,fill=0)
 c.setStrokeColor(color('#C8C3C6')); c.circle(0,0,6.3,stroke=1,fill=0)
 c.setStrokeColor(color(ink));c.setLineWidth(.68); c.setLineCap(1)
 c.line(-11.4,-5.7,-11.4,5.8)
 for j in [-1,1]: c.line(-11.4+j,5.8,-11.4+j,2.4)
 c.line(-12.4,2.4,-10.4,2.4)
 c.line(11,-5.7,11,5.8); c.line(11,5.8,10,0);c.line(10,0,11,0)
 c.setStrokeColor(color(accent)); c.setLineWidth(3.5)
 c.line(-7,-26,7,-26)
 c.restoreState()
label(474,132,'7:45','Display',24,accent)
rule(217);rule(313)
c.setStrokeColor(color(line));c.setLineWidth(.85);c.line(257,792-236,257,792-294)
label(38,240,'HOST    /    6 OF 6 REPLIED','Bold',9,accent)
label(38,266,'No tables fit yet.','Display',18,ink)
label(38,289,'Saturday at 7:30 PM in Tribeca','Main',10.5,muted)
label(278,240,'PRIVATE REQUEST    /    ONE GUEST','Bold',9,accent)
label(278,266,'“Could you do 7:45 instead?”','Display',18,ink)
label(278,289,'That’s 15 minutes later. It opens a table for six.','Main',10.5,muted)

label(38,343,'How a meal comes together','Display',20)
steps=[('Propose a meal','The host picks a date, time, neighborhood and one or more restaurants. The host decides separately if guests can invite friends and suggest places.'),('Make room for one more','A friend invites a sixth diner, who suggests a restaurant. Mealtime checks the new party size against table availability and group menu rules.'),('Ask one person privately','Five diners can make 7:45. One marked 7:30 as flexible. Only that person gets the question, and a no stays private.'),('Book and share','The host rechecks the table, books and shares a confirmed plan. Anyone can host or join without a Bilt account.')]

for i,(h,b) in enumerate(steps):
 x=38+280*(i%2); y=369+74*(i//2)
 label(x,y,str(i+1).zfill(2),'Bold',10,accent);label(x+23,y,h,'Bold',12)
 end=wrap(x,y+17,b,251,10.8,13.8,muted)
 print(i,end)
rule(503)
label(38,530,'What the judges can try','Display',20)
rows=[('String Web Access','Check Gran Morsi’s group policy against its menu with JavaScript rendering.'),('Vert  /  UI & UX','Answer privately on one phone and watch the host’s shortlist update on another.'),('Bilt  /  Optional','Try a sample offer tie and review the $570 Bilt Checkout staging cart.'),('Netlify','Join on a Netlify site and watch Netlify Server sync the table over WebSockets.'),('EEG  /  Grand Prize','Try the dinner for six solo. Switch between the host and guest views.')]
for i,(a,b) in enumerate(rows):
 y=554+i*21
 label(38,y,a,'Bold',10.3,ink)
 print(a, fm.stringWidth(b,'Main',10.3))
 label(151,y,b,'Main',10.3,muted)
rule(661)
label(38,685,'TRIBECA    /    WHAT CHANGES AT SIX?','Bold',9,accent)
wrap(38,707,'At six, One White Street has a $2,500 minimum. Gran Morsi recommends its $95 menu at six and requires it at twelve. Bilt accepted the $570 test cart. The hosted page requires access.',535,11.5,15.4)
label(38,756,'Sample times, replies and offers. Guests can join without Bilt. The host books directly with the restaurant.','Main',9.4,muted)
x=38
for title,url in [('One White Street FAQ','https://onewhitestreetnyc.com/faqs'),('Gran Morsi menu','https://www.granmorsi.com/menu'),('Group booking terms','https://www.opentable.com/r/gran-morsi-new-york')]:
 w=fm.stringWidth(title,'Bold',9)
 label(x,778,title,'Bold',9,ink)
 rule(780,x,x+w,ink)
 c.linkURL(url,(x,11,x+w,23),relative=0,thickness=0)
 x+=w+17

c.save()
