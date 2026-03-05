import React, { useState, useEffect, useRef } from 'react';
import {
  PaperAirplaneIcon,
  UserCircleIcon,
  CpuChipIcon,
  PaperClipIcon,
  XMarkIcon as XMarkIconFileRemove,
  XMarkIcon as CloseIcon,
  CheckCircleIcon,
  XCircleIcon,
} from '@heroicons/react/24/outline';
import Skeleton from 'react-loading-skeleton';

// ─── Read API endpoint from .env ─────────────────────────────────────────────
const BACKEND_BASE_URL = import.meta.env.VITE_BACKEND_BASE_URL ?? 'http://127.0.0.1:8080';
const API_ENDPOINT = `${BACKEND_BASE_URL}/api/v1/check_drawing_workflow`;

const DYNAMIC_SUGGESTIONS = [
  'What is the drawing number and revision?',
  'List all materials specified in the title block.',
  'What are the general tolerance notes?',
  'Extract the designer and checker information.',
];

function MetadataChatWidget({ onClose }) {
  const [currentQuery, setCurrentQuery] = useState('');
  const [messages, setMessages] = useState([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isStreaming, setIsStreaming] = useState(false);
  const [selectedFile, setSelectedFile] = useState(null);
  const [filePreview, setFilePreview] = useState(null);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [workflowPlan, setWorkflowPlan] = useState([]);

  const chatContainerRef = useRef(null);
  const fileInputRef = useRef(null);

  useEffect(() => {
    if (chatContainerRef.current) {
      chatContainerRef.current.scrollTop = chatContainerRef.current.scrollHeight;
    }
  }, [messages, isLoading, workflowPlan]);

  const addMessage = (sender, text, attachment = null) => {
    setMessages(prev => [...prev, { id: Date.now() + Math.random(), sender, text, attachment }]);
  };

  const sendQueryToBackend = async (queryText, file) => {
    setIsLoading(true);
    setIsStreaming(true);
    setWorkflowPlan([]);
    let botResponseText = "Sorry, I couldn't retrieve the information at this moment.";

    const formData = new FormData();
    formData.append('custom_conditions', queryText);
    formData.append('drawing_image', file);

    try {
      const response = await fetch(API_ENDPOINT, { method: 'POST', body: formData });

      if (!response.ok) {
        setIsStreaming(false);
        let errorDetail = `API Error ${response.status}: ${response.statusText}`;
        try {
          const serverErrorText = await response.text();
          if (serverErrorText) errorDetail += ` - Server: ${serverErrorText}`;
        } catch (_) {}
        botResponseText = `Failed to start workflow: ${errorDetail}`;
        addMessage('bot', botResponseText);
        throw new Error(errorDetail);
      }

      if (!response.body) {
        setIsStreaming(false);
        botResponseText = 'Response body is null, cannot process stream.';
        addMessage('bot', botResponseText);
        throw new Error(botResponseText);
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let finalBotMessageAdded = false;

      while (true) {
        const { done, value } = await reader.read();
        if (done) {
          if (!finalBotMessageAdded) addMessage('bot', botResponseText);
          setIsStreaming(false);
          break;
        }

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() || '';

        for (const line of lines) {
          const trimmedLine = line.trim();
          if (!trimmedLine.startsWith('data:')) continue;
          const jsonData = trimmedLine.substring('data:'.length).trim();
          try {
            const sseEvent = JSON.parse(jsonData);

            if (sseEvent.event === 'plan_received' && sseEvent.data.plan) {
              setWorkflowPlan(sseEvent.data.plan.map(step => ({ ...step, status: 'pending', message: 'Waiting...' })));
            } else if (sseEvent.event === 'step_update' && sseEvent.data) {
              setWorkflowPlan(prev =>
                prev.map((step, index) =>
                  index === sseEvent.data.stepIndex
                    ? { ...step, status: sseEvent.data.status, message: sseEvent.data.message, toolName: sseEvent.data.toolName, descriptionFromEvent: sseEvent.data.description }
                    : step
                )
              );
            } else if (sseEvent.event === 'result') {
              const resultData = JSON.parse(sseEvent.data);
              if (resultData.status === 'success' && resultData.quality_results?.conditions_results) {
                const items = resultData.quality_results.conditions_results.items;
                if (Array.isArray(items) && items.length > 0) {
                  const comments = items.map(i => i.comments).filter(c => typeof c === 'string' && c.trim()).join('\n\n');
                  botResponseText = comments || 'Analysis successful, but no detailed comments were found.';
                } else if (resultData.final_report) {
                  botResponseText = resultData.final_report.trim();
                } else {
                  botResponseText = 'Analysis successful, but no specific answer found for your query.';
                }
              } else if (resultData.final_report) {
                botResponseText = resultData.final_report;
              } else {
                botResponseText = 'Received a result, but it is not in the expected format for chat.';
              }
              addMessage('bot', botResponseText);
              finalBotMessageAdded = true;
              setIsStreaming(false);
              reader.cancel();
              break;
            } else if (sseEvent.event === 'error') {
              const errorData = JSON.parse(sseEvent.data);
              botResponseText = errorData.final_report || errorData.workflow_errors?.join(', ') || 'An error occurred during workflow.';
              addMessage('bot', botResponseText);
              finalBotMessageAdded = true;
              setIsStreaming(false);
              reader.cancel();
              break;
            }
          } catch (parseError) {
            console.warn('Failed to parse SSE JSON (ChatWidget):', parseError, jsonData);
          }
        }
        if (finalBotMessageAdded) break;
      }
    } catch (error) {
      setIsStreaming(false);
      if (!false) addMessage('bot', `Sorry, I encountered an error: ${error.message}. Please try again.`);
    } finally {
      setIsLoading(false);
    }
  };

  const handleSubmitQuery = async (e) => {
    if (e) e.preventDefault();
    const trimmedQuery = currentQuery.trim();
    if (!selectedFile) { addMessage('bot', 'Please attach a file to proceed with your query.'); return; }
    if (!trimmedQuery) { addMessage('bot', 'Please type a question about the drawing.'); return; }
    addMessage('user', trimmedQuery, { name: selectedFile.name, previewUrl: filePreview });
    setCurrentQuery('');
    await sendQueryToBackend(trimmedQuery, selectedFile);
  };

  const handleSuggestionClick = async (question) => {
    if (!selectedFile) { addMessage('bot', 'Please attach a file before asking a question.'); setShowSuggestions(false); return; }
    addMessage('user', question, { name: selectedFile.name, previewUrl: filePreview });
    setCurrentQuery('');
    setShowSuggestions(false);
    await sendQueryToBackend(question, selectedFile);
  };

  const handleFileChange = (event) => {
    const file = event.target.files[0];
    if (file) {
      setSelectedFile(file);
      setMessages([]);
      setWorkflowPlan([]);
      if (file.type.startsWith('image/')) {
        const reader = new FileReader();
        reader.onloadend = () => setFilePreview(reader.result);
        reader.readAsDataURL(file);
      } else {
        setFilePreview(null);
      }
    } else {
      setSelectedFile(null);
      setFilePreview(null);
      setMessages([]);
      setWorkflowPlan([]);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleRemoveFile = () => {
    setSelectedFile(null);
    setFilePreview(null);
    setMessages([]);
    setWorkflowPlan([]);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const renderStepStatusIcon = (status) => {
    switch (status) {
      case 'loading':   return <svg className="animate-spin h-4 w-4 text-blue-500 mr-2 flex-shrink-0" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"/><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"/></svg>;
      case 'completed': return <CheckCircleIcon className="h-4 w-4 text-green-500 mr-2 flex-shrink-0" />;
      case 'error':     return <XCircleIcon className="h-4 w-4 text-red-500 mr-2 flex-shrink-0" />;
      case 'pending':   return <div className="h-4 w-4 mr-2 flex-shrink-0 flex items-center justify-center"><div className="h-1.5 w-1.5 bg-gray-400 rounded-full" /></div>;
      default:          return <div className="h-4 w-4 mr-2 flex-shrink-0" />;
    }
  };

  return (
    /* Full-width on mobile (<sm), fixed 400px on sm+ screens */
    <div className="fixed bottom-20 right-2 left-2 sm:left-auto sm:right-6 w-auto sm:w-[400px] h-[calc(100vh-12rem)] max-h-[600px] bg-white rounded-xl shadow-2xl border border-gray-300 flex flex-col z-40 overflow-hidden">

      {/* Header */}
      <div className="flex items-center justify-between p-3 border-b border-gray-200 bg-slate-50 rounded-t-xl">
        <h2 className="text-md font-semibold text-slate-700">Inspect Drawing</h2>
        <button onClick={onClose}
          className="p-1 text-slate-500 hover:text-slate-700 rounded-md focus:outline-none focus:ring-2 focus:ring-sky-500"
          aria-label="Close chat">
          <CloseIcon className="h-5 w-5" />
        </button>
      </div>

      {/* Chat Body */}
      <div ref={chatContainerRef} className="flex-grow overflow-y-auto p-4 space-y-4">
        {messages.length === 0 && !isLoading && !isStreaming && (
          <p className="text-center text-sm text-gray-400 italic mt-4">
            {selectedFile ? `Ask a question about "${selectedFile.name}" or use suggestions.` : 'Upload a Drawing File and Inspect it.'}
          </p>
        )}

        {messages.map((msg) => (
          <div key={msg.id} className={`flex items-start space-x-2.5 ${msg.sender === 'user' ? 'justify-end' : 'justify-start'}`}>
            {msg.sender === 'bot' && (
              <div className="flex-shrink-0">
                <CpuChipIcon className="h-7 w-7 text-sky-600 bg-sky-100 rounded-full p-1" />
              </div>
            )}
            <div className="max-w-[80%]">
              <div className={`px-3 py-2 rounded-lg shadow-sm text-sm ${
                msg.sender === 'user'
                  ? 'bg-sky-500 text-white rounded-br-none'
                  : 'bg-gray-100 text-gray-800 rounded-bl-none border border-gray-200'
              }`}>
                <p className="whitespace-pre-wrap">{msg.text}</p>
                {msg.sender === 'user' && msg.attachment?.previewUrl && (
                  <div className="mt-1.5 border-t border-sky-400 pt-1.5">
                    <img src={msg.attachment.previewUrl} alt={msg.attachment.name || 'Attached image'}
                      className="max-w-[180px] max-h-28 rounded object-contain bg-white p-0.5" />
                  </div>
                )}
              </div>
            </div>
            {msg.sender === 'user' && (
              <div className="flex-shrink-0">
                <UserCircleIcon className="h-7 w-7 text-gray-500 bg-gray-100 rounded-full p-0.5" />
              </div>
            )}
          </div>
        ))}

        {isStreaming && workflowPlan.length > 0 && (
          <div className="mt-4 p-3 bg-gray-100 rounded-md shadow-inner">
            <h3 className="text-sm font-semibold text-gray-600 mb-2">Workflow Progress:</h3>
            <ul className="space-y-2 text-sm">
              {workflowPlan.map((step, index) => (
                <li key={index} className="flex items-center">
                  {renderStepStatusIcon(step.status)}
                  <span className={`flex-grow text-xs sm:text-sm ${
                    step.status === 'error' ? 'text-red-600' :
                    step.status === 'completed' ? 'text-green-600' : 'text-gray-800'
                  }`}>
                    {step.descriptionFromEvent || step.description || step.toolName || `Step ${index + 1}`}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {isLoading && !isStreaming && (
          <div className="flex items-start space-x-2.5 justify-start">
            <div className="flex-shrink-0"><CpuChipIcon className="h-7 w-7 text-sky-600 bg-sky-100 rounded-full p-1" /></div>
            <div className="inline-block p-2.5 shadow-sm bg-gray-100 border border-gray-200 rounded-tr-lg rounded-br-lg rounded-bl-lg" style={{ minWidth: '100px' }}>
              <Skeleton count={1} height={8} width={50} style={{ marginBottom: '5px' }} baseColor="#e2e8f0" highlightColor="#f1f5f9" />
              <Skeleton count={1} height={8} width={100} baseColor="#e2e8f0" highlightColor="#f1f5f9" />
            </div>
          </div>
        )}
      </div>

      {/* Footer / Input */}
      <div className="p-3 border-t border-gray-200 bg-slate-50 rounded-b-xl">
        {selectedFile && (
          <div className="mb-2 p-1.5 border border-gray-300 rounded-md bg-gray-100 flex justify-between items-center shadow-sm text-xs">
            <span className="text-gray-700 truncate mr-2 overflow-hidden whitespace-nowrap" style={{ maxWidth: '260px' }}>
              {filePreview && <img src={filePreview} alt="Preview" className="w-6 h-6 object-cover inline mr-1.5 rounded-sm" />}
              {!filePreview && <PaperClipIcon className="w-3 h-3 inline mr-1.5 text-gray-500" />}
              {selectedFile.name}
            </span>
            <button onClick={handleRemoveFile} disabled={isLoading}
              className="text-red-500 hover:text-red-700 flex-shrink-0 focus:outline-none focus:ring-1 focus:ring-red-500 rounded-full p-0.5 disabled:opacity-50"
              aria-label="Remove file">
              <XMarkIconFileRemove className="h-4 w-4" />
            </button>
          </div>
        )}

        {showSuggestions && selectedFile && (
          <div className="mb-2">
            <div className="flex flex-wrap gap-1.5">
              {DYNAMIC_SUGGESTIONS.map((q, index) => (
                <button key={index} type="button"
                  onClick={() => handleSuggestionClick(q)}
                  className="suggestion-button-class bg-sky-50 hover:bg-sky-100 text-sky-700 text-xs font-medium py-1 px-2 rounded-md transition-colors duration-150 focus:outline-none focus:ring-1 focus:ring-sky-400 disabled:opacity-60 disabled:cursor-not-allowed"
                  disabled={isLoading || !selectedFile}>
                  {q}
                </button>
              ))}
            </div>
          </div>
        )}

        <form onSubmit={handleSubmitQuery} className="flex items-center space-x-2">
          <input type="file" ref={fileInputRef} onChange={handleFileChange} className="hidden"
            accept="image/*,application/pdf,.dwg,.dxf" disabled={isLoading} />
          <button type="button" onClick={() => fileInputRef.current.click()} disabled={isLoading}
            aria-label="Attach file"
            className="p-2 text-gray-500 hover:text-sky-600 disabled:opacity-50 disabled:cursor-not-allowed focus:outline-none focus:ring-1 focus:ring-sky-500 rounded-lg border border-gray-300 bg-white hover:bg-gray-50 flex-shrink-0">
            <PaperClipIcon className="h-5 w-5" />
          </button>
          <div className="flex-grow relative">
            <textarea
              id="chat-widget-input"
              style={{ minHeight: '42px', maxHeight: '90px' }}
              className="w-full p-2.5 pr-4 border border-gray-300 rounded-lg focus:ring-2 focus:ring-sky-500 focus:border-sky-500 sm:text-sm leading-relaxed overflow-y-auto resize-none"
              placeholder={selectedFile ? 'Ask about the file...' : 'Attach file first...'}
              value={currentQuery}
              onChange={(e) => setCurrentQuery(e.target.value)}
              rows={1}
              onKeyPress={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); handleSubmitQuery(); } }}
              onFocus={() => { if (selectedFile) setShowSuggestions(true); }}
              onBlur={() => { setTimeout(() => { if (!document.activeElement?.closest('.suggestion-button-class')) setShowSuggestions(false); }, 150); }}
              disabled={isLoading || !selectedFile}
            />
          </div>
          <button type="submit"
            disabled={!selectedFile || isLoading || !currentQuery.trim()}
            aria-label="Send message"
            className="p-2.5 bg-sky-500 hover:bg-sky-600 text-white rounded-lg disabled:bg-gray-400 disabled:cursor-not-allowed focus:outline-none focus:ring-2 focus:ring-sky-500 focus:ring-offset-1 flex-shrink-0 self-center">
            <PaperAirplaneIcon className="h-5 w-5" />
          </button>
        </form>
      </div>
    </div>
  );
}

export default MetadataChatWidget;
