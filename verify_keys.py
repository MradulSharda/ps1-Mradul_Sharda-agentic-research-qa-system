import os
from pathlib import Path
from dotenv import load_dotenv
import google.generativeai as genai

# Load environment variables relative to the script's path
script_dir = Path(__file__).parent
env_path = script_dir / "backend" / ".env"
load_dotenv(dotenv_path=env_path)


GEMINI_API_KEY = os.getenv("GEMINI_API_KEY")

print("Checking Gemini API Configuration...")
if not GEMINI_API_KEY:
    print("❌ ERROR: GEMINI_API_KEY is not set in backend/.env")
    exit(1)

try:
    genai.configure(api_key=GEMINI_API_KEY)
    print("✅ API Key configured.")
    
    # Test Embeddings
    print("Testing embedding generation (models/gemini-embedding-001)...")
    try:
        embed_response = genai.embed_content(
            model="models/gemini-embedding-001",
            content="Hello World",
            task_type="retrieval_query"
        )
        embedding = embed_response.get("embedding", [])
        print(f"✅ Success! Embedding generated with dimensions: {len(embedding)}")
    except Exception as embed_err:
        print(f"❌ Embedding Error: {embed_err}")
        print("\nAttempting to list all models available in your environment supporting embedContent...")
        try:
            found_any = False
            for m in genai.list_models():
                if 'embedContent' in m.supported_generation_methods:
                    print(f" - {m.name}")
                    found_any = True
            if not found_any:
                print("No models supporting 'embedContent' were found in the list.")
        except Exception as list_err:
            print(f"Could not list models: {list_err}")
        exit(1)
        
    # Test Generation
    generation_models = [
        "models/gemini-2.5-flash", 
        "models/gemini-2.0-flash", 
        "models/gemini-flash-latest"
    ]
    
    success_model = None
    for model_name in generation_models:
        print(f"Testing completion generation ({model_name})...")
        try:
            model = genai.GenerativeModel(model_name)
            resp = model.generate_content("Say hello in one word.")
            print(f"✅ Success! Response: {resp.text.strip()}")
            success_model = model_name
            break
        except Exception as gen_err:
            print(f"❌ Failed for {model_name}: {gen_err}\n")
            
    if not success_model:
        print("❌ ERROR: All generation models failed due to quota or configuration limits.")
        print("\nAttempting to list all models available in your environment supporting generateContent...")
        try:
            found_any = False
            for m in genai.list_models():
                if 'generateContent' in m.supported_generation_methods:
                    print(f" - {m.name}")
                    found_any = True
            if not found_any:
                print("No models supporting 'generateContent' were found in the list.")
        except Exception as list_err:
            print(f"Could not list models: {list_err}")
        exit(1)
        
    print(f"\n🎉 Everything works! Your active model is: {success_model}")
except Exception as e:
    print(f"❌ ERROR: Failed to run Gemini API calls. Details: {e}")
