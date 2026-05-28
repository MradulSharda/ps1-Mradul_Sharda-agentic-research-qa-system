import io
from typing import List, Dict, Any
from pypdf import PdfReader

def extract_pdf_chunks(file_bytes: bytes, chunk_size: int = 800, overlap: int = 150) -> List[Dict[str, Any]]:
    """
    Parses a PDF file from bytes and extracts text chunks.
    Maintains page number mapping for precise citation attribution.
    
    Args:
        file_bytes: Raw bytes of the uploaded PDF file.
        chunk_size: Maximum character length of each chunk.
        overlap: Overlapping character length between consecutive chunks.
        
    Returns:
        A list of dictionaries containing:
        - 'content': The text chunk content (str)
        - 'page_number': 1-based page index (int)
        - 'chunk_index': The index of this chunk relative to the page (int)
    """
    pdf_file = io.BytesIO(file_bytes)
    reader = PdfReader(pdf_file)
    total_pages = len(reader.pages)
    
    all_chunks = []
    
    for page_idx in range(total_pages):
        page = reader.pages[page_idx]
        page_number = page_idx + 1
        text = page.extract_text()
        
        if not text:
            continue
            
        # Clean up whitespace and normalise spacing
        text = " ".join(text.split()).strip()
        if not text:
            continue
            
        if len(text) <= chunk_size:
            all_chunks.append({
                "content": text,
                "page_number": page_number,
                "chunk_index": 0
            })
        else:
            # Implement sliding window chunking for this page
            start = 0
            chunk_idx = 0
            while start < len(text):
                end = min(start + chunk_size, len(text))
                chunk_text = text[start:end]
                
                # Only add chunks that contain non-trivial text
                if len(chunk_text.strip()) > 50:
                    all_chunks.append({
                        "content": chunk_text,
                        "page_number": page_number,
                        "chunk_index": chunk_idx
                    })
                    chunk_idx += 1
                    
                # Break if we reached the end of the text
                if end == len(text):
                    break
                    
                start += (chunk_size - overlap)
                
    # Filter out any whitespace-only chunks to prevent API errors
    return [c for c in all_chunks if c["content"].strip()]
