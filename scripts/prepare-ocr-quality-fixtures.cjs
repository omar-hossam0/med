const { chromium }=require('playwright');
const fs=require('node:fs/promises');
const path=require('node:path');
(async()=>{
 const dir=path.resolve('.test-artifacts/ux-ocr-quality'); await fs.mkdir(dir,{recursive:true});
 const browser=await chromium.launch({channel:'msedge',headless:true});
 try {
 const page=await browser.newPage({viewport:{width:1500,height:660},deviceScaleFactor:1});
 const render=async(file,content,extra='')=>{await page.setContent(`<html><meta charset="utf-8"><style>body{font:40px Arial;margin:55px;color:#101010;background:white}h1{font-size:44px;margin:0 0 24px}p{margin:14px 0} ${extra}</style>${content}</html>`);await page.screenshot({path:path.join(dir,file)});};
 const english='<h1>FICTIONAL MEDORA LAB TEST</h1><p>Report Date: 2026-10-15</p><p>Hemoglobin: 13.8 g/dL</p><p>Fasting glucose: 94 mg/dL</p><p>Blood pressure: 120/80</p>';
 const mixed='<h1 dir="rtl">تقرير طبي تجريبي</h1><p dir="rtl">التاريخ: <bdi>2026-10-15</bdi></p><p dir="rtl">ضغط الدم: <bdi>120/80</bdi></p><p dir="rtl">الهيموجلوبين: <bdi>13.8 g/dL</bdi></p><p dir="rtl">سكر صائم: <bdi>94 mg/dL</bdi></p>';
 await render('english.png',english);await render('mixed.png',mixed);await render('rotated.png',english,'body{transform:rotate(3deg);transform-origin:40% 45%}');
 await render('faint.png',english,'body{color:#8a8a8a;font-size:26px} h1{font-size:29px}');
 await render('blank.png','');
 await page.setContent(`<html><meta charset="utf-8"><style>body{font:28px Arial} section{break-after:page}</style><section>${english}</section><section>${mixed}</section></html>`);await page.pdf({path:path.join(dir,'multipage.pdf'),format:'A4'});
 }finally{await browser.close();}
})().catch(e=>{console.error(e.message);process.exitCode=1});
