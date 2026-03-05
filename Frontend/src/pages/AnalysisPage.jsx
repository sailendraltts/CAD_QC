import React, { useState, useEffect, useRef, useCallback } from 'react';
import * as XLSX from 'xlsx';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  ExclamationTriangleIcon,
  MagnifyingGlassIcon,
  CheckCircleIcon,
  XCircleIcon,
  ArrowDownTrayIcon,
  HandThumbUpIcon,
  HandThumbDownIcon,
  ShareIcon,
} from '@heroicons/react/24/outline';
import MetadataChatWidget from '../components/chat/MetadataChatWidget';
import 'react-loading-skeleton/dist/skeleton.css';

// ─── Read from .env (Vite injects VITE_* vars at build time) ─────────────────
const BACKEND_BASE_URL = import.meta.env.VITE_BACKEND_BASE_URL ?? 'http://127.0.0.1:8080';
const LOG_API_URL      = import.meta.env.VITE_LOG_API_URL      ?? 'http://127.0.0.1:8081';

function AnalysisPage() {
  const [errorMessage, setErrorMessage] = useState(null);
  const [pageStatus, setPageStatus] = useState('idle');
  const location = useLocation();
  const navigate = useNavigate();
  const { files: submittedFiles } = location.state || {};

  const [finalExcelData, setFinalExcelData] = useState(null);
  const [excelPreviewHtml, setExcelPreviewHtml] = useState(null);
  const [finalReportContent, setFinalReportContent] = useState(null);
  const [excelPathFromApi, setExcelPathFromApi] = useState(null);
  const [isChatOpen, setIsChatOpen] = useState(false);
  const [workflowPlan, setWorkflowPlan] = useState([]);
  const [generalMessages, setGeneralMessages] = useState([]);
  const [currentJpgFileIdentifier, setCurrentJpgFileIdentifier] = useState(null);
  const orchestratorCallStatusRef = useRef({});

  const logInteraction = useCallback(async (eventType, eventPayload, explicitSessionId = null) => {
    const sessionId = explicitSessionId || currentJpgFileIdentifier || 'N/A_SESSION_ID_NOT_SET';
    const logData = {
      sessionId,
      eventType,
      timestamp: new Date().toISOString(),
      payload: eventPayload,
    };
    try {
      const response = await fetch(`${LOG_API_URL}/api/v1/log_interaction`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(logData),
      });
      if (!response.ok) {
        const errorText = await response.text();
        console.error(`Failed to log interaction (${eventType}): ${response.status} ${errorText}`);
      }
    } catch (error) {
      console.error(`Error sending interaction log (${eventType}):`, error);
    }
  }, [currentJpgFileIdentifier]);

  const fetchExcelFile = useCallback(async (filePath) => {
    const downloadUrl = `${BACKEND_BASE_URL}/download_file?path=${encodeURIComponent(filePath)}`;
    const response = await fetch(downloadUrl);
    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(`Failed to download Excel file (${response.status}): ${errorText || response.statusText}`);
    }
    return response.arrayBuffer();
  }, []);

  const generateExcelPreview = useCallback((arrayBuffer) => {
    try {
      const workbook = XLSX.read(arrayBuffer, { type: 'array' });
      const firstSheetName = workbook.SheetNames[0];
      if (!firstSheetName) throw new Error('Excel file contains no sheets.');
      const worksheet = workbook.Sheets[firstSheetName];
      setExcelPreviewHtml(XLSX.utils.sheet_to_html(worksheet, { FONT: 'Arial', FS: 10, table_class: 'xlsx-table' }));
    } catch (error) {
      setErrorMessage(prev => `${prev ? prev + ' ' : ''}Failed to generate Excel preview: ${error.message}`);
      setExcelPreviewHtml("<p class='text-red-500'>Error generating Excel preview. The file might be corrupted.</p>");
    }
  }, []);

  useEffect(() => {
    if (!submittedFiles || !submittedFiles.jpgFile) {
      setErrorMessage('jpgFile is missing. Please return to the upload page and try again.');
      setPageStatus('error');
      return;
    }
    if (!(submittedFiles.jpgFile instanceof File)) {
      setErrorMessage('jpgFile is not a valid File object. Please check the upload process.');
      setPageStatus('error');
      return;
    }

    const jpgFileId = `${submittedFiles.jpgFile.name}_${submittedFiles.jpgFile.size}_${submittedFiles.jpgFile.lastModified}`;
    setCurrentJpgFileIdentifier(jpgFileId);

    if (orchestratorCallStatusRef.current[jpgFileId] && orchestratorCallStatusRef.current[jpgFileId] !== 'error') return;

    orchestratorCallStatusRef.current[jpgFileId] = 'calling';
    setPageStatus('connecting');
    setErrorMessage(null);
    setExcelPreviewHtml(null);
    setFinalReportContent(null);
    setWorkflowPlan([]);
    setGeneralMessages([]);
    setExcelPathFromApi(null);

    const formData = new FormData();
    formData.append('drawing_image', submittedFiles.jpgFile);
    if (submittedFiles.excelFile) formData.append('checklist_excel', submittedFiles.excelFile);
    if (submittedFiles.customConditions) formData.append('custom_conditions', submittedFiles.customConditions);

    const processStream = async () => {
      try {
        const response = await fetch(`${BACKEND_BASE_URL}/api/v1/check_drawing_workflow`, {
          method: 'POST',
          body: formData,
        });
        if (!response.ok) {
          const errorText = await response.text();
          throw new Error(`API Error ${response.status}: ${errorText || response.statusText}`);
        }
        if (!response.body) throw new Error('Response body is null, cannot process stream.');

        setPageStatus('streaming');
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;

          buffer += decoder.decode(value, { stream: true });
          const potentialMessages = buffer.split('\n');
          buffer = potentialMessages.pop() || '';

          for (const msgLine of potentialMessages) {
            const trimmedLine = msgLine.trim();
            if (!trimmedLine.startsWith('data:')) continue;
            const jsonData = trimmedLine.substring('data:'.length).trim();
            try {
              const sseEvent = JSON.parse(jsonData);

              if (sseEvent.event === 'plan_received' && sseEvent.data.plan) {
                setWorkflowPlan(sseEvent.data.plan.map(step => ({ ...step, status: 'pending', message: 'Waiting...' })));
                setGeneralMessages(prev => [...prev, { type: 'info', message: sseEvent.data.message || 'Execution plan received.' }]);
              } else if (sseEvent.event === 'step_update' && sseEvent.data) {
                setWorkflowPlan(prevPlan =>
                  prevPlan.map((step, index) =>
                    index === sseEvent.data.stepIndex
                      ? { ...step, status: sseEvent.data.status, message: sseEvent.data.message, toolName: sseEvent.data.toolName, descriptionFromEvent: sseEvent.data.description }
                      : step
                  )
                );
              } else if (sseEvent.event === 'status_update' && sseEvent.data) {
                setGeneralMessages(prev => [...prev, { type: sseEvent.data.type, message: sseEvent.data.message }]);
              } else if (sseEvent.event === 'result') {
                const resultData = JSON.parse(sseEvent.data);
                orchestratorCallStatusRef.current[jpgFileId] = 'completed';
                setFinalReportContent(resultData.final_report);
                const currentExcelPath = resultData.quality_results?.excel_path || resultData.updated_excel;
                setExcelPathFromApi(currentExcelPath || null);

                logInteraction('analysis_result', {
                  inputs: {
                    jpgFileName: submittedFiles.jpgFile.name,
                    jpgFileSize: submittedFiles.jpgFile.size,
                    excelFileName: submittedFiles.excelFile?.name || null,
                    customConditions: submittedFiles.customConditions || null,
                  },
                  output: { finalReport: resultData.final_report, excelPath: currentExcelPath },
                  status: 'completed',
                  source: 'AnalysisPageWorkflowResult',
                }, jpgFileId);

                if (currentExcelPath) {
                  try {
                    const excelBuffer = await fetchExcelFile(currentExcelPath);
                    setFinalExcelData(excelBuffer);
                    generateExcelPreview(excelBuffer);
                  } catch (excelError) {
                    setErrorMessage(prev => `${prev ? prev + ' ' : ''}Failed to load/preview Excel: ${excelError.message}.`);
                    setExcelPreviewHtml("<p class='text-red-500'>Error loading Excel preview.</p>");
                  }
                }
                setPageStatus('completed');
                reader.cancel();
                return;
              } else if (sseEvent.event === 'error') {
                const errorData = JSON.parse(sseEvent.data);
                orchestratorCallStatusRef.current[jpgFileId] = 'error_event';
                setErrorMessage(errorData.final_report || errorData.workflow_errors?.join(', ') || 'An error occurred during workflow.');
                logInteraction('analysis_result', {
                  inputs: { jpgFileName: submittedFiles.jpgFile.name },
                  errorMessage: errorData.final_report || 'workflow error',
                  status: 'error_workflow',
                  source: 'AnalysisPageWorkflowError',
                }, jpgFileId);
                setPageStatus('error');
                reader.cancel();
                return;
              }
            } catch (parseError) {
              console.error('Failed to parse SSE JSON:', parseError, jsonData);
            }
          }
        }
      } catch (err) {
        orchestratorCallStatusRef.current[jpgFileId] = 'error';
        setErrorMessage(err.message || 'Failed to connect or process stream from the orchestrator service.');
        logInteraction('analysis_result', {
          inputs: { jpgFileName: submittedFiles.jpgFile.name },
          errorMessage: err.message,
          status: 'error_network_or_setup',
          source: 'AnalysisPageSetupError',
        }, jpgFileId);
        setPageStatus('error');
        setExcelPathFromApi(null);
      }
    };

    processStream();
  }, [submittedFiles, fetchExcelFile, generateExcelPreview, logInteraction]);

  const handleDownloadExcel = () => {
    if (!finalExcelData) { setErrorMessage('No Excel file available for download.'); return; }
    try {
      const blob = new Blob([finalExcelData], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const pathParts = excelPathFromApi ? excelPathFromApi.split(/[\\/]/) : [];
      a.download = excelPathFromApi && pathParts.length > 0
        ? pathParts[pathParts.length - 1]
        : `analysis_output_${new Date().toISOString().split('T')[0]}.xlsx`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch (error) {
      setErrorMessage(`Failed to download Excel: ${error.message}`);
    }
  };

  const handleFeedback = (feedbackType) => {
    if (!currentJpgFileIdentifier) return;
    logInteraction('user_feedback', { feedback: feedbackType, source: 'AnalysisPageResults' });
  };

  const renderStepStatusIcon = (status) => {
    switch (status) {
      case 'loading':
        return <svg className="animate-spin h-5 w-5 text-blue-500 mr-3 flex-shrink-0" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"/><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"/></svg>;
      case 'completed': return <CheckCircleIcon className="h-5 w-5 text-green-500 mr-3 flex-shrink-0" />;
      case 'error':     return <XCircleIcon className="h-5 w-5 text-red-500 mr-3 flex-shrink-0" />;
      case 'pending':   return <div className="h-5 w-5 mr-3 flex-shrink-0 flex items-center justify-center"><div className="h-2.5 w-2.5 bg-gray-400 rounded-full" /></div>;
      default:          return <div className="h-5 w-5 mr-3 flex-shrink-0" />;
    }
  };

  const renderMainContent = () => {
    if (pageStatus === 'connecting' || pageStatus === 'streaming') {
      return (
        <div className="w-full max-w-2xl p-3 sm:p-4">
          {pageStatus === 'streaming' && (
            <div className="text-center mb-4">
              <svg className="animate-spin h-10 w-10 sm:h-12 sm:w-12 text-blue-600 mx-auto" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"/>
                <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"/>
              </svg>
              <span className="text-gray-600 text-sm">Processing workflow...</span>
            </div>
          )}
          <h2 className="text-xl sm:text-2xl font-semibold text-gray-700 mb-6 text-center">
            {pageStatus === 'connecting' ? 'Connecting to Analysis Service...' : 'Analysis in Progress...'}
          </h2>

          {workflowPlan.length > 0 && (
            <div className="space-y-3">
              <h3 className="text-lg sm:text-xl font-semibold text-gray-700 mb-3">Workflow</h3>
              {workflowPlan.map((step, index) => (
                <div key={index} className={`p-3 sm:p-4 rounded-lg shadow-sm flex items-start ${
                  step.status === 'error'     ? 'bg-red-50 border-l-4 border-red-500' :
                  step.status === 'completed' ? 'bg-green-50 border-l-4 border-green-500' :
                  step.status === 'loading'   ? 'bg-blue-50 border-l-4 border-blue-500 animate-pulse' :
                  'bg-white border-l-4 border-gray-300'
                }`}>
                  {renderStepStatusIcon(step.status)}
                  <div className="flex-grow">
                    <p className="text-sm sm:text-md font-semibold text-gray-800">
                      {step.descriptionFromEvent || step.description || step.toolName || `Step ${index + 1}`}
                    </p>
                    {step.message && step.status !== 'pending' && (
                      <p className={`text-xs sm:text-sm mt-1 ${
                        step.status === 'error' ? 'text-red-700' :
                        step.status === 'completed' ? 'text-green-700' : 'text-gray-600'
                      }`}>{step.message}</p>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}

          {pageStatus === 'connecting' && workflowPlan.length === 0 && (
            <div className="text-center mt-8">
              <svg className="animate-spin h-10 w-10 sm:h-12 sm:w-12 text-blue-600 mx-auto" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"/>
                <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"/>
              </svg>
              <p className="mt-4 text-base sm:text-lg text-gray-500">Establishing connection, please wait...</p>
            </div>
          )}
        </div>
      );
    }

    if (pageStatus === 'error' && errorMessage) {
      return (
        <div className="text-center text-red-600 p-4 sm:p-6 bg-red-50 rounded-lg shadow-lg max-w-lg mx-auto">
          <ExclamationTriangleIcon className="h-12 w-12 sm:h-16 sm:w-16 text-red-500 mx-auto mb-4" />
          <p className="text-xl sm:text-2xl font-semibold mb-2">Analysis Error</p>
          <p className="mt-1 text-base sm:text-lg">{errorMessage}</p>
          <button
            onClick={() => navigate('/')}
            className="mt-4 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-sm font-semibold"
          >
            ← Back to Upload
          </button>
        </div>
      );
    }

    if (pageStatus === 'completed') {
      return (
        <div className="w-full flex flex-col items-center p-3 sm:p-4">
          <h2 className="text-2xl sm:text-3xl font-bold text-gray-800 mb-6 sm:mb-8 text-center">Analysis Complete</h2>

          {excelPathFromApi && (
            <div className="w-full max-w-4xl mb-6 sm:mb-8 bg-white p-4 sm:p-6 rounded-xl shadow-xl">
              <h3 className="text-xl sm:text-2xl font-semibold text-gray-700 mb-4">Excel Output</h3>
              {excelPreviewHtml && !excelPreviewHtml.includes('text-red-500') && (
                <div
                  className="w-full min-h-[100px] h-auto overflow-auto border rounded-lg bg-gray-50 shadow-inner p-3 mb-4"
                  style={{ maxHeight: 'min(60vh, 400px)' }}
                  dangerouslySetInnerHTML={{ __html: excelPreviewHtml }}
                />
              )}
              {excelPreviewHtml && excelPreviewHtml.includes('text-red-500') && (
                <div className="text-red-600 p-4 border border-red-300 bg-red-50 rounded-md mt-2 mb-4"
                  dangerouslySetInnerHTML={{ __html: excelPreviewHtml }} />
              )}
              {finalExcelData && (
                <div className="flex flex-wrap items-center gap-3 mt-4">
                  <button onClick={handleDownloadExcel}
                    className="flex items-center px-4 py-2 bg-sky-500 hover:bg-sky-600 text-white font-semibold rounded-lg shadow-md focus:outline-none focus:ring-2 focus:ring-sky-400 transition-colors text-sm">
                    <ArrowDownTrayIcon className="h-5 w-5 mr-2" /><span>Download</span>
                  </button>
                  <button onClick={() => handleFeedback('positive')}
                    className="p-2 text-gray-500 hover:text-green-600 bg-gray-100 hover:bg-green-100 rounded-full focus:outline-none focus:ring-2 focus:ring-green-500 transition-colors"
                    title="Thumbs Up"><HandThumbUpIcon className="h-6 w-6" /></button>
                  <button onClick={() => handleFeedback('negative')}
                    className="p-2 text-gray-500 hover:text-red-600 bg-gray-100 hover:bg-red-100 rounded-full focus:outline-none focus:ring-2 focus:ring-red-500 transition-colors"
                    title="Thumbs Down"><HandThumbDownIcon className="h-6 w-6" /></button>
                  <button onClick={() => alert('Share functionality to be implemented.')}
                    className="p-2 text-gray-500 hover:text-blue-600 bg-gray-100 hover:bg-blue-100 rounded-full focus:outline-none focus:ring-2 focus:ring-blue-500 transition-colors"
                    title="Share"><ShareIcon className="h-6 w-6" /></button>
                </div>
              )}
              {!finalExcelData && excelPathFromApi && (
                <div className="text-center text-orange-600 p-4 border border-orange-300 bg-orange-50 rounded-md mt-2">
                  <ExclamationTriangleIcon className="h-8 w-8 text-orange-500 mx-auto mb-2" />
                  <p className="text-base font-semibold">Excel Data Unavailable</p>
                  <p className="mt-1 text-sm">The Excel file could not be loaded at this time.</p>
                </div>
              )}
            </div>
          )}

          {finalReportContent && (
            <div className="w-full max-w-4xl mt-4 p-4 sm:p-6 border rounded-xl bg-white shadow-xl">
              <h3 className="text-xl sm:text-2xl font-semibold text-gray-700 mb-4">Final Report</h3>
              <pre className="whitespace-pre-wrap break-words text-xs sm:text-sm text-gray-800 bg-gray-50 p-4 sm:p-6 rounded-lg shadow-inner overflow-x-auto">
                {finalReportContent}
              </pre>
            </div>
          )}

          {!excelPathFromApi && !finalReportContent && (
            <p className="text-gray-500 mt-4 text-base sm:text-lg">No analysis results available to display.</p>
          )}
        </div>
      );
    }

    return <p className="text-gray-500 text-lg">Please upload files from the Quality Check page first.</p>;
  };

  return (
    <div className="min-h-screen w-full flex flex-col items-center justify-start bg-gray-100 p-3 sm:p-6 overflow-y-auto">
      {renderMainContent()}

      {/* Floating Inspect Button — icon-only on mobile */}
      <button
        onClick={() => setIsChatOpen(prev => !prev)}
        className="fixed bottom-6 right-4 sm:right-8 bg-blue-600 hover:bg-blue-700 text-white font-semibold rounded-full shadow-xl transition-all duration-300 ease-in-out hover:scale-110 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-opacity-75 z-30 flex items-center px-3 sm:px-6 py-3 sm:py-4 text-base sm:text-lg"
        title={isChatOpen ? 'Close Inspect Drawing' : 'Open Inspect Drawing'}
      >
        <MagnifyingGlassIcon className="h-6 w-6 sm:h-7 sm:w-7 sm:mr-2.5" />
        <span className="hidden sm:inline">Inspect Drawing</span>
      </button>

      {isChatOpen && <MetadataChatWidget onClose={() => setIsChatOpen(false)} />}
    </div>
  );
}

export default AnalysisPage;
