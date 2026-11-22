document.addEventListener('DOMContentLoaded', () => {
    const uploadForm = document.getElementById('uploadForm');
    const pdfInput = document.getElementById('pdfInput');
    const dropZone = document.getElementById('dropZone');
    const fileStatus = document.getElementById('fileStatus');
    const fileName = document.getElementById('fileName');
    const fileSize = document.getElementById('fileSize');
    const processBtn = document.getElementById('processBtn');
    const activeDocCard = document.getElementById('activeDocCard');
    const activeDocText = document.getElementById('activeDocText');
    const sessionStatusBadge = document.getElementById('sessionStatusBadge');
    
    const chatForm = document.getElementById('chatForm');
    const queryInput = document.getElementById('queryInput');
    const sendBtn = document.getElementById('sendBtn');
    const chatMessages = document.getElementById('chatMessages');
    const toastContainer = document.getElementById('toastContainer');
    
    const uploadUrl = uploadForm.dataset.url;
    const askUrl = chatForm.dataset.url;
    const csrfToken = document.querySelector('[name=csrfmiddlewaretoken]').value;
    
    let isDocumentReady = !sendBtn.disabled;
    let selectedFile = null;
    
    // Enable or lock chat input & send button
    function setChatEnabled(enabled, docTitle = '') {
        isDocumentReady = enabled;
        queryInput.disabled = !enabled;
        sendBtn.disabled = !enabled;
        queryInput.placeholder = enabled
        ? 'Ask a question about your PDF...'
        : 'Upload & process a PDF first to unlock chat...';
        
        if (enabled) {
            activeDocCard.classList.remove('d-none');
            const label = docTitle ? `Indexed: ${docTitle}` : 'Document indexed & ready';
            activeDocText.textContent = label;
            activeDocText.title = label;
            sessionStatusBadge.textContent = 'Document Ready';
        }
    }
    
    function scrollToBottom(smooth = true) {
        chatMessages.scrollTo({
            top: chatMessages.scrollHeight,
            behavior: smooth ? 'smooth' : 'auto'
        });
    }
    
    // Toast notification helper
    function showToast(message, type = 'success') {
        const alert = document.createElement('div');
        alert.className = `alert alert-${type}`;
        alert.innerHTML = `
            <span>${message}</span>
            <button type="button" class="close-btn" aria-label="Close">&times;</button>
        `;
        alert.querySelector('.close-btn').addEventListener('click', () => alert.remove());
        toastContainer.appendChild(alert);
        setTimeout(() => alert.remove(), 4500);
    }
    
    // Clean Markdown -> HTML Parser with uniform list alignment
    function formatMarkdown(rawText) {
        let text = rawText
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
        
        // 1. Preserve fenced code/diagram blocks (```...```)
        const codeBlocks = [];
        text = text.replace(/```[\w]*\n?([\s\S]*?)```/g, (_, code) => {
            const index = codeBlocks.length;
            codeBlocks.push(`<pre><code>${code.trim()}</code></pre>`);
            return `__CODE_BLOCK_${index}__`;
        });
        
        // 2. Inline code (`...`)
        text = text.replace(/`([^`]+)`/g, '<code class="inline-code">$1</code>');
        
        // 3. Bold (**...**)
        text = text.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
        
        // 4. Headings (#, ##, ###, ####)
        text = text.replace(/^#{1,4}\s+(.+)$/gm, '<h3>$1</h3>');
        
        // 5. Convert ALL list items (+ sub-bullets, * / - bullets, and 1. numbered items) before wrapping
        text = text.replace(/^\s*\+\s+(.+)$/gm, '<li class="sub-bullet">$1</li>');
        text = text.replace(/^\s*(?:[\*\-]|\d+\.)\s+(.+)$/gm, '<li>$1</li>');
        
        // 6. Wrap consecutive <li> items into a single clean <ul>
        text = text.replace(/((?:<li(?:\s+class="sub-bullet")?>[\s\S]*?<\/li>\s*)+)/g, '<ul>$1</ul>');
        
        // 7. Clean line breaks
        text = text.replace(/\n/g, '<br>');
        text = text
        .replace(/<ul><br>/g, '<ul>')
        .replace(/<\/li><br>/g, '</li>')
        .replace(/<\/ul><br>/g, '</ul>')
        .replace(/<\/h3><br>/g, '</h3>');
        
        // 8. Restore code blocks
        codeBlocks.forEach((block, index) => {
            text = text.replace(`__CODE_BLOCK_${index}__`, block);
        });
        
        return text;
    }
    
    // Attach formatted HTML + Copy button to bot responses
    function populateBotBubble(bubbleElement, rawText) {
        bubbleElement.innerHTML = `<div class="bot-content">${formatMarkdown(rawText)}</div>`;
        
        const copyBtn = document.createElement('button');
        copyBtn.type = 'button';
        copyBtn.className = 'copy-msg-btn';
        copyBtn.textContent = 'Copy answer';
        copyBtn.addEventListener('click', () => {
            navigator.clipboard.writeText(rawText).then(() => {
                copyBtn.textContent = 'Copied!';
                setTimeout(() => (copyBtn.textContent = 'Copy answer'), 2000);
            });
        });
        
        bubbleElement.appendChild(copyBtn);
    }
    
    // Format pre-existing chat history on page load
    document.querySelectorAll('.message-bot[data-raw="true"]').forEach((bubble) => {
        populateBotBubble(bubble, bubble.textContent.trim());
    });
    scrollToBottom(false);
    
    // Handle single selected File object & unlock Process button
    function handleFileSelect(file) {
        if (!file) return;
        const isPdf = file.type === 'application/pdf' || (file.name && file.name.toLowerCase().endsWith('.pdf'));
        if (!isPdf) {
            showToast('Please upload a valid PDF document (.pdf).', 'error');
            pdfInput.value = '';
            selectedFile = null;
            processBtn.disabled = true;
            return;
        }
        selectedFile = file;
        fileName.textContent = file.name;
        fileName.title = file.name;
        fileSize.textContent = (file.size / 1024).toFixed(1) + ' KB';
        fileStatus.classList.remove('d-none');
        processBtn.disabled = false;
    }
    
    // Open file picker on click or keyboard activation
    dropZone.addEventListener('click', (e) => {
        if (e.target !== pdfInput) {
            pdfInput.value = '';
            pdfInput.click();
        }
    });
    
    dropZone.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            pdfInput.value = '';
            pdfInput.click();
        }
    });
    
    pdfInput.addEventListener('change', (e) => {
        const file = e.target.files && e.target.files.item(0);
        if (file) {
            handleFileSelect(file);
        }
    });
    
    ['dragenter', 'dragover'].forEach(evt => {
        dropZone.addEventListener(evt, (e) => {
            e.preventDefault();
            dropZone.classList.add('dragover');
        });
    });
    
    ['dragleave', 'drop'].forEach(evt => {
        dropZone.addEventListener(evt, (e) => {
            e.preventDefault();
            dropZone.classList.remove('dragover');
        });
    });
    
    dropZone.addEventListener('drop', (e) => {
        const file = e.dataTransfer.files && e.dataTransfer.files.item(0);
        if (file) {
            handleFileSelect(file);
        }
    });
    
    // Upload & index PDF
    uploadForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const fileToUpload = selectedFile || (pdfInput.files && pdfInput.files.item(0));
        if (!fileToUpload) {
            showToast('Please choose a PDF file first.', 'error');
            return;
        }
        
        const selectedFileName = fileToUpload.name;
        const formData = new FormData();
        formData.append('uploaded_file', fileToUpload);
        formData.append('csrfmiddlewaretoken', csrfToken);
        
        processBtn.disabled = true;
        processBtn.textContent = 'Indexing PDF...';
        
        try {
            const response = await fetch(uploadUrl, {
                method: 'POST',
                body: formData
            });
            const data = await response.json();
            
            if (response.ok) {
                showToast(data.success, 'success');
                setChatEnabled(true, selectedFileName);
                
                chatMessages.innerHTML = `
                    <div class="message-bot">
                        <strong class="bot-header">Document Indexed Successfully</strong>
                        <p>${data.success} Click a suggested prompt below or type your own question:</p>
                        <div class="prompt-chips">
                            <button type="button" class="prompt-chip" data-prompt="Provide a clear, structured summary of this document.">Summarize document</button>
                            <button type="button" class="prompt-chip" data-prompt="What are the key takeaways and main points?">Key takeaways</button>
                            <button type="button" class="prompt-chip" data-prompt="List the most important terms or concepts explained in this PDF.">Important concepts</button>
                        </div>
                    </div>`;
                
                chatMessages.querySelectorAll('.prompt-chip').forEach((chip) => {
                    chip.addEventListener('click', () => {
                        queryInput.value = chip.dataset.prompt;
                        chatForm.dispatchEvent(new Event('submit'));
                    });
                });
                
                queryInput.focus();
            } else {
                showToast(data.error || 'Error processing document.', 'error');
            }
        } catch (err) {
            showToast('Network error while uploading PDF.', 'error');
        } finally {
            processBtn.disabled = false;
            processBtn.textContent = 'Process Document';
        }
    });
    
    // Submit chat question with live NDJSON token streaming
    chatForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (!isDocumentReady) return;
        const query = queryInput.value.trim();
        if (!query) return;
        const userBubble = document.createElement('div');
        userBubble.className = 'message-user';
        userBubble.textContent = query;
        chatMessages.appendChild(userBubble);
        const botBubble = document.createElement('div');
        botBubble.className = 'message-bot generation-loading-pulse';
        botBubble.textContent = 'Searching document...';
        chatMessages.appendChild(botBubble);
        scrollToBottom(true);
        queryInput.value = '';
        queryInput.disabled = true;
        sendBtn.disabled = true;
        const formData = new FormData();
        formData.append('query', query);
        formData.append('csrfmiddlewaretoken', csrfToken);
        try {
            const response = await fetch(askUrl, {
                method: 'POST',
                body: formData
            });
            if (!response.ok) {
                botBubble.classList.remove('generation-loading-pulse');
                const errData = await response.json().catch(() => ({}));
                botBubble.textContent = errData.error || 'Could not generate a response.';
                return;
            }
            const reader = response.body.getReader();
            const decoder = new TextDecoder('utf-8');
            let accumulatedText = '';
            let buffer = '';
            let firstTokenReceived = false;
            while (true) {
                const { done, value } = await reader.read();
                if (done) break;
                buffer += decoder.decode(value, { stream: true });
                const lines = buffer.split('\n');
                buffer = lines.pop();
                for (const line of lines) {
                    if (!line.trim()) continue;
                    try {
                        const parsed = JSON.parse(line);
                        if (parsed.token) {
                            if (!firstTokenReceived) {
                                botBubble.classList.remove('generation-loading-pulse');
                                firstTokenReceived = true;
                            }
                            accumulatedText += parsed.token;
                            botBubble.innerHTML = `<div class="bot-content">${formatMarkdown(accumulatedText)}</div>`;
                            chatMessages.scrollTop = chatMessages.scrollHeight;
                        }
                    } catch (err) {
                        // Ignore incomplete JSON frames
                    }
                }
            }
            populateBotBubble(botBubble, accumulatedText || 'No response received.');
        } catch (err) {
            botBubble.classList.remove('generation-loading-pulse');
            botBubble.textContent = 'Connection error. Please ensure Django and Ollama are running.';
        } finally {
            queryInput.disabled = false;
            sendBtn.disabled = false;
            scrollToBottom(true);
            queryInput.focus();
        }
    });
});