import os, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'midecalRag'))
if not os.environ.get('MEDORA_OCR_TEST_ROOT') or not os.environ.get('COLLECTION_NAME','').startswith('medora_ux05_'):
    raise RuntimeError('Isolated OCR test target required')
from qdrant_client import QdrantClient
from app.services import vectorstore, ingest_pipeline
import uvicorn
root=Path(os.environ['MEDORA_OCR_TEST_ROOT'])
local=QdrantClient(path=str(root/'vectors'))
vectorstore._cached_client=lambda: local
# Real manifest, chunking and local Qdrant lifecycle; synthetic vectors avoid
# loading a remote model during OCR review verification.
ingest_pipeline.default_pipeline.embed = ingest_pipeline.fake_embed
vectorstore.ensure_collection()
from app.main import app
uvicorn.run(app, host='127.0.0.1',port=int(os.environ['MEDORA_RAG_TEST_PORT']),log_level='warning')
