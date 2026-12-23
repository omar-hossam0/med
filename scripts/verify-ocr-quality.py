import json, time, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'Medora-ocr-service'))
from app.services.ocr_engine import extract_document, get_available_tesseract_langs
root=Path(__file__).resolve().parents[1]/'.test-artifacts'/'ux-ocr-quality'
expected={'english.png':['2026-10-15','13.8','g/dL','94','mg/dL','120/80'],'mixed.png':['2026-10-15','120/80','13.8','g/dL','94','mg/dL','ضغط','الهيموجلوبين'],'rotated.png':['2026-10-15','13.8','g/dL','94','mg/dL','120/80'],'faint.png':['2026-10-15','13.8','g/dL','94','mg/dL','120/80'],'multipage.pdf':['2026-10-15','13.8','g/dL','94','mg/dL','120/80','ضغط'],'blank.png':[]}
results=[]
for filename,tokens in expected.items():
    t=time.monotonic()
    try:
        result=extract_document((root/filename).read_bytes(),engine='tesseract'); output=result.output
        row={'file':filename,'engine':result.engine_used,'pages':result.pages_processed,'page_line_counts':result.page_line_counts,'tokens_found':[v for v in tokens if v.casefold() in output.raw_text.casefold()], 'tokens_missing':[v for v in tokens if v.casefold() not in output.raw_text.casefold()], 'date':output.extracted_date,'ordered_lines':output.lines,'duration_seconds':round(time.monotonic()-t,2)}
    except Exception as error:
        row={'file':filename,'failure':type(error).__name__,'duration_seconds':round(time.monotonic()-t,2)}
    results.append(row);print(filename, 'found', len(row.get('tokens_found',[])), 'missing',len(row.get('tokens_missing',[])),row.get('failure',''))
(root/'local-results.json').write_text(json.dumps({'languages':get_available_tesseract_langs(),'results':results},ensure_ascii=False,indent=2),encoding='utf-8')
