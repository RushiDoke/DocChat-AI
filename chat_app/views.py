import os
import json
import chromadb
from groq import Groq
from django.shortcuts import render, redirect
from django.http import JsonResponse, StreamingHttpResponse
from pypdf import PdfReader

DB_CLIENT = chromadb.PersistentClient(path="./chroma_db")
COLLECTION = DB_CLIENT.get_or_create_collection("Documents")

GROQ_CLIENT = Groq(api_key=os.environ.get("GROQ_API_KEY"))
LLM_MODEL = "openai/gpt-oss-120b"


def chat_home(request):
    chat_history = request.session.get('chat_history', [])
    return render(request, 'chat_app/index.html', {'chat_history': chat_history})


def upload_pdf(request):
    if request.method != "POST":
        return JsonResponse({'error': 'Invalid request method.'}, status=400)

    pdf_file = request.FILES.get('uploaded_file')
    if not pdf_file:
        return JsonResponse({'error': 'No file uploaded.'}, status=400)

    try:
        reader = PdfReader(pdf_file)
        full_text = "\n".join([page.extract_text() or "" for page in reader.pages])

        if not full_text.strip():
            return JsonResponse({'error': 'The uploaded PDF appears to be empty.'}, status=400)

        chunk_size = 1000
        chunks = [
            full_text[i:i + chunk_size].strip()
            for i in range(0, len(full_text), chunk_size)
            if full_text[i:i + chunk_size].strip()
        ]

        global COLLECTION
        try:
            DB_CLIENT.delete_collection("Documents")
        except Exception:
            pass

        COLLECTION = DB_CLIENT.get_or_create_collection("Documents")

        ids = [f"doc_chunk_{i}" for i in range(len(chunks))]
        documents = [chunk for chunk in chunks]

        if ids:
            COLLECTION.add(ids=ids, documents=documents)

        if 'chat_history' in request.session:
            del request.session['chat_history']
            request.session.modified = True

        return JsonResponse({
            'success': f"Successfully indexed {len(chunks)} fragments from '{pdf_file.name}'."
        })

    except Exception as e:
        return JsonResponse({'error': f"Processing failed: {str(e)}"}, status=500)


def ask_query(request):
    if request.method != "POST":
        return JsonResponse({'error': 'Invalid request method.'}, status=400)

    user_query = request.POST.get('query', '').strip()
    if not user_query:
        return JsonResponse({'error': 'Query cannot be empty.'}, status=400)

    context_str = "No specific document context found."

    try:
        results = COLLECTION.query(query_texts=[user_query], n_results=3)
        raw_docs = results.get('documents', [[]])

        retrieved_docs = (
            raw_docs[0]
            if raw_docs and isinstance(raw_docs, list) and len(raw_docs) > 0 and isinstance(raw_docs[0], list)
            else raw_docs
        )
        cleaned_docs = [str(doc).strip() for doc in retrieved_docs if doc]

        if cleaned_docs:
            context_str = "\n---\n".join(cleaned_docs)

    except Exception as e:
        return JsonResponse({'error': f"Context retrieval failure: {str(e)}"}, status=500)

    system_prompt = (
        "You are an expert document assistant. Use exclusively the following pieces of context to answer the question. "
        "If you do not know the answer based on this context, state clearly that it is not found.\n\n"
        "Formatting Rules:\n"
        "- Format your answer cleanly using Markdown headings (###), bullet points (*), and **bold** key terms.\n"
        "- Wrap any code snippets, formulas, or ASCII diagrams inside fenced code blocks (```).\n"
        "- Keep explanations well-structured, concise, and easy to read.\n\n"
        f"CONTEXT:\n{context_str}"
    )

    chat_history = request.session.get('chat_history', [])
    chat_history.append({'user_chat': user_query, 'response_chat': ''})
    request.session['chat_history'] = chat_history
    request.session.modified = True

    def token_stream():
        full_reply = []
        try:
            stream = GROQ_CLIENT.chat.completions.create(
                model=LLM_MODEL,
                messages=[
                    {'role': 'system', 'content': system_prompt},
                    {'role': 'user', 'content': user_query}
                ],
                stream=True
            )
            for chunk in stream:
                token = chunk.choices[0].delta.content or ""
                if token:
                    full_reply.append(token)
                    yield json.dumps({'token': token}) + "\n"
        except Exception as e:
            err_msg = f"\n\nError during synthesis: {str(e)}"
            full_reply.append(err_msg)
            yield json.dumps({'token': err_msg}) + "\n"
        finally:
            history = request.session.get('chat_history', [])
            if history:
                history[-1]['response_chat'] = "".join(full_reply)
                request.session['chat_history'] = history
                request.session.save()

    response = StreamingHttpResponse(token_stream(), content_type='application/x-ndjson; charset=utf-8')
    response['X-Accel-Buffering'] = 'no'
    response['Cache-Control'] = 'no-cache'
    return response


def clear_chat(request):
    if 'chat_history' in request.session:
        del request.session['chat_history']
    return redirect('chat_home')
