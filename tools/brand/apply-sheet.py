#!/usr/bin/env python3
"""One-time: apply Warren's Dec 5 2026 brand sheet to apps/<d>/content.json (name, brand block)."""
import json, collections
S = {
 'duganlabs': ('DuganLabs','DuganLabs is the product studio behind GreenPut and BaseNative.','#3730a3',None,'duganlabs'),
 'greenput': ('GreenPut','GreenPut runs the workflow engines that turn small-business leads into revenue.','#0b6b45','#6ee7b7','greenput'),
 'basenative': ('BaseNative','BaseNative builds on the web platform, not around it: semantic HTML, native APIs, no lock-in.','#f5c518',None,'basenative'),
 'warrendugan': ('WarrenDugan','Warren Dugan builds GreenPut and BaseNative at DuganLabs.','#c8102e',None,'warrendugan'),
 'warrenmd': ('WarrenMD','WarrenMD, named for the sunken town of Warren, Maryland. Games, builds and side quests.','#1c5d8c',None,'warrenmd'),
 'hipowerinc': ('HiPowerInc','HiPowerInc, powered by GreenPut. Coming soon.','#ffe600',None,'hipowerinc'),
 't4bs': ('T4BS','T4BS. A game. Sign in and play.','#c4168a',None,'t4bs'),
 'boxsized': ('BoxSized','BoxSized: dev notes from building DuganLabs, sized to fit.','#c19a6b',None,'boxsized'),
 'pendingbusiness': ('PendingBusiness','PendingBusiness. Private.','#475569',None,'pendingbusiness'),
 'theduganhouse': ('TheDuganHouse','TheDuganHouse: our home, run on BaseNative.','#7d9a7e',None,'theduganhouse'),
 'visitnorthwood': ('VisitNorthwood',"VisitNorthwood: local businesses, events and what's happening in Northwood.",'#1e5b3f',None,'visitnorthwood'),
}
for d,(name,desc,primary,secondary,mark) in S.items():
    p=f'apps/{d}/content.json'
    c=json.load(open(p),object_pairs_hook=collections.OrderedDict)
    out=collections.OrderedDict()
    for k,v in c.items():
        if k in ('theme','monogram'): continue
        out[k]=v
        if k=='name': out[k]=name
    b=collections.OrderedDict(primary=primary)
    if secondary: b['secondary']=secondary
    b['mark']=mark; b['description']=desc
    # place brand right after status
    new=collections.OrderedDict()
    for k,v in out.items():
        new[k]=v
        if k=='status': new['brand']=b
    if d=='duganlabs': new['idea']=desc
    json.dump(new,open(p,'w'),indent=2,ensure_ascii=False); open(p,'a').write('\n')
    print('ok',d)
