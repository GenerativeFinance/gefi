"""Separate deterministic synthetic development fixtures; not the archived GF-M12 DGP."""
from __future__ import annotations

from copy import deepcopy
from hashlib import sha256
import io
import json
from pathlib import Path

from PIL import Image, ImageDraw, ImageEnhance

VERSION='synthetic-claim-image-development-1.0.0'
FIXTURE=Path(__file__).resolve().parent/'fixtures/gfm12-development-trace-v1.json'


def spec():return json.loads(FIXTURE.read_text())


def encode(image,quality):
    out=io.BytesIO();image.save(out,format='JPEG',quality=quality,subsampling=2,optimize=False)
    return out.getvalue()


def render(group,device='A'):
    """Keyed pixels have no dependence on libc rand, global RNG or call order."""
    s=spec();w,h=s['dimensions'];family=group['family'];shift=group['sceneInstance']*3+(2 if device=='B' else 0)
    image=Image.new('RGB',(w,h));pixels=image.load()
    for y in range(h):
        for x in range(w):pixels[x,y]=(80+(y*70//h)+family*12,100+x*60//w,180-family*20)
    draw=ImageDraw.Draw(image)
    draw.rectangle((20+shift,25,100+shift,85),fill=(170-family*20,50+family*35,40))
    draw.ellipse((90+shift,55,145+shift,110),fill=(30,150-family*25,75+family*30))
    draw.polygon([(15+shift,100),(45+shift,45),(65+shift,105)],fill=(210,185-family*30,80))
    key=f'{VERSION}/{s["seed"]}/{group["id"]}/{device}'.encode()
    noise=b''.join(sha256(key+i.to_bytes(4,'big')).digest() for i in range((w*h+31)//32))
    values=[]
    for i,rgb in enumerate(image.getdata()):
        n=noise[i]%9-4;values.append(tuple(max(0,min(255,c+n)) for c in rgb))
    image.putdata(values)
    return image


def transform(source,variant,group):
    if variant in ('original','exact_copy','missing_hash_copy'):return source
    image=Image.open(io.BytesIO(source)).convert('RGB')
    if variant=='jpeg_q70':return encode(image,70)
    if variant=='jpeg_q40':return encode(image,40)
    if variant=='crop_8pct':return encode(image.crop((12,9,148,111)),90)
    if variant=='rotate_3deg':return encode(image.rotate(3,resample=Image.Resampling.BILINEAR,fillcolor=(0,0,0)),90)
    if variant=='legitimate_brightness_same_claim':return encode(ImageEnhance.Brightness(image).enhance(1.15),90)
    if variant=='authorized_device_reencode':return encode(image.resize((136,102),Image.Resampling.BICUBIC),65)
    if variant=='independent_device_recapture':return encode(render(group,'B'),80)
    raise ValueError(variant)


def population(payload_dir=None,groups=None):
    s=spec();claims={};images=[];truth={};payloads={};timestamps=s['timestamps']
    for group in s['groups'] if groups is None else groups:
        original=None if payload_dir is not None else encode(render(group),90)
        for v in s['variants']:
            iid=group['id']+'.'+v['id'];cid=group['id']+'.claim.'+('original' if v['sameClaim'] else v['id'])
            payload=(Path(payload_dir)/(iid+'.jpg')).read_bytes() if payload_dir is not None else transform(original,v['id'],group)
            claims[cid]={'id':cid,'claimantId':group['id']+'.claimant.'+('original' if v['sameClaim'] else v['id']),
                         'peerGroup':'synthetic','lossDate':timestamps['lossDate'],'reportedAt':timestamps['reportedAt'],
                         'amountMinor':'10000','currency':'EUR'}
            missing=v['id']=='missing_hash_copy'
            images.append({'id':iid,'claimId':cid,'uploadedAt':timestamps['uploadedAt'],
                           'captureTimestamp':None if missing else timestamps['captureTimestamp'],
                           'modifiedAt':None if missing else timestamps['modifiedAt'],'exifPresent':not missing,
                           'perceptualHash':None,'byteSize':len(payload)})
            truth[iid]={'groupId':group['id'],'sceneFamily':group['family'],'variant':v['id'],'category':v['category'],
                        'sourceImageId':group['id']+'.original','contentReuse':v['contentReuse'],
                        'requiresReview':v['requiresReview'],'deviceId':None if missing else group['id']+'.device.'+
                        ('B' if v['id'] in ('authorized_device_reencode','independent_device_recapture') else 'A')}
            payloads[iid]=payload
    return {'claims':[claims[k] for k in sorted(claims)],'images':sorted(images,key=lambda r:r['id']),
            'truth':truth,'payloads':payloads,'spec':deepcopy(s)}
