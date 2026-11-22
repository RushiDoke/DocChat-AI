import os
import re
import json
from groq import Groq
from django.shortcuts import render, redirect
from django.http import JsonResponse, StreamingHttpResponse
from pypdf import PdfReader

GROQ_CLIENT = Groq(api_key=os.environ.get("GROQ_API_KEY"))
LLM_MODEL = "openai/gpt-oss-120b"


def _get_top_chunks(chunks, query, top_k=4):
    """Lightweight keyword overlap retrieval using zero extra RAM."""
    if not chunks:
        return []
    query_words = set(re.findall(r"\w+", query.lower()))
    if not query_words:
        return chunks[:top_k]

    scored = []
    for idx, chunk in enumerate(chunks):
        chunk_words = set(re.findall(r"\w+", chunk.lower()))
        score = len(query_words & chunk_words)
        scored.append((score, -idx, chunk))

    scored.sort(reverse=True)
    return [item[2] for item in scored[:top_k]]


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

        chunk_size = 1500
        chunks = [
            full_text[i:i + chunk_size].strip()
            for i in range(0, len(full_text), chunk_size)
            if full_text[i:i + chunk_size].strip()
        ]

        # Save extracted chunks directly in session (lightweight, works on 512MB RAM)
        request.session['pdf_chunks'] = chunks[:40]
        request.session['pdf_name'] = pdf_file.name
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

    chunks = request.session.get('pdf_chunks', [])
    if not chunks:
        return JsonResponse({'error': 'Please upload and process a PDF first.'}, status=400)

    top_chunks = _get_top_chunks(chunks, user_query, top_k=4)
    context_str = "\n---\n".join(top_chunks) if top_chunks else "No specific document context found."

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
