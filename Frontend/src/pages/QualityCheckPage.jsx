import React, { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import * as XLSX from 'xlsx';
import { MagnifyingGlassIcon } from '@heroicons/react/24/outline';
import MetadataChatWidget from '../components/chat/MetadataChatWidget';

function QualityCheckPage() {
  const [files, setFiles] = useState({ jpgFile: null, excelFile: null });
  const [imagePreviews, setImagePreviews] = useState({ jpgFile: null });
  const [fileErrors, setFileErrors] = useState({ jpgFile: null, excelFile: null });
  const [excelPreviewHtml, setExcelPreviewHtml] = useState(null);
  const [isChatOpen, setIsChatOpen] = useState(false);
  const navigate = useNavigate();

  const jpgFileRef = useRef(null);
  const excelFileRef = useRef(null);
  const inputRefMap = { jpgFile: jpgFileRef, excelFile: excelFileRef };

  const validateFileType = (file, acceptedTypesString) => {
    if (!file) return false;
    const acceptedTypes = acceptedTypesString.toLowerCase().split(',').map(t => t.trim());
    const fileName = file.name.toLowerCase();
    const fileMimeType = file.type.toLowerCase();
    return acceptedTypes.some(type => {
      if (type.startsWith('.')) return fileName.endsWith(type);
      if (type.includes('/')) {
        if (type.endsWith('/*')) return fileMimeType.startsWith(type.slice(0, -2));
        return fileMimeType === type;
      }
      return false;
    });
  };

  const handleFileChange = (e) => {
    const { name, files: selectedFilesList, accept: acceptedTypesString } = e.target;
    const selectedFile = selectedFilesList[0];
    setFileErrors(prev => ({ ...prev, [name]: null }));

    if (name === 'jpgFile' && imagePreviews.jpgFile) {
      URL.revokeObjectURL(imagePreviews.jpgFile);
      setImagePreviews(prev => ({ ...prev, jpgFile: null }));
    }
    if (name === 'excelFile' && excelPreviewHtml) setExcelPreviewHtml(null);

    if (!selectedFile) {
      setFiles(prev => ({ ...prev, [name]: null }));
      return;
    }

    if (!validateFileType(selectedFile, acceptedTypesString)) {
      setFileErrors(prev => ({
        ...prev,
        [name]: `Invalid file type. Expected: ${acceptedTypesString.replace(/,/g, ', ')}`,
      }));
      setFiles(prev => ({ ...prev, [name]: null }));
      if (inputRefMap[name]?.current) inputRefMap[name].current.value = null;
      return;
    }

    setFiles(prev => ({ ...prev, [name]: selectedFile }));

    if (name === 'jpgFile') {
      setImagePreviews(prev => ({ ...prev, jpgFile: URL.createObjectURL(selectedFile) }));
    } else if (name === 'excelFile') {
      const reader = new FileReader();
      reader.onload = (event) => {
        try {
          const workbook = XLSX.read(event.target.result, { type: 'array' });
          const sheet = workbook.Sheets[workbook.SheetNames[0]];
          if (!sheet) throw new Error('Excel file contains no sheets.');
          setExcelPreviewHtml(XLSX.utils.sheet_to_html(sheet, { FONT: 'Arial', FS: 10, table_class: 'xlsx-table' }));
        } catch (error) {
          setFileErrors(prev => ({ ...prev, [name]: `Invalid Excel file: ${error.message}` }));
          setExcelPreviewHtml(null);
          setFiles(prev => ({ ...prev, [name]: null }));
          if (inputRefMap[name]?.current) inputRefMap[name].current.value = null;
        }
      };
      reader.onerror = () => {
        setFileErrors(prev => ({ ...prev, [name]: 'Error reading file for preview.' }));
        setExcelPreviewHtml(null);
        setFiles(prev => ({ ...prev, [name]: null }));
        if (inputRefMap[name]?.current) inputRefMap[name].current.value = null;
      };
      reader.readAsArrayBuffer(selectedFile);
    }
  };

  const handleDeselectFile = (name) => {
    setFiles(prev => ({ ...prev, [name]: null }));
    if (name === 'jpgFile' && imagePreviews.jpgFile) {
      URL.revokeObjectURL(imagePreviews.jpgFile);
      setImagePreviews(prev => ({ ...prev, jpgFile: null }));
    }
    if (name === 'excelFile') setExcelPreviewHtml(null);
    setFileErrors(prev => ({ ...prev, [name]: null }));
    if (inputRefMap[name]?.current) inputRefMap[name].current.value = null;
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    const allFilesSelected = files.jpgFile && files.excelFile;
    const hasFileErrors = Object.values(fileErrors).some(err => err !== null);
    if (allFilesSelected && !hasFileErrors) {
      navigate('/dashboard/analysis', { state: { files } });
    } else {
      alert(hasFileErrors
        ? 'Please correct the file errors before submitting.'
        : 'Please select both the JPG file and the Excel file.');
    }
  };

  useEffect(() => {
    const jpgPreview = imagePreviews.jpgFile;
    return () => { if (jpgPreview) URL.revokeObjectURL(jpgPreview); };
  }, [imagePreviews.jpgFile]);

  const renderFileSection = (id, label, acceptedFileType, inputRef) => (
    <div className="mb-4">
      <div className="mb-1">
        <label htmlFor={id} className="block text-sm font-medium text-gray-700 mb-1">{label}:</label>
        <input
          type="file" id={id} name={id} accept={acceptedFileType}
          onChange={handleFileChange} ref={inputRef}
          className="mt-1 block w-full text-sm text-gray-500 file:mr-4 file:py-2 file:px-4 file:rounded-md file:border-0 file:text-sm file:font-semibold file:bg-blue-50 file:text-blue-700 hover:file:bg-blue-100"
        />
      </div>
      {files[id] && (
        <div className="mt-2 flex items-center justify-between text-xs text-gray-600 bg-gray-100 p-2 rounded">
          <span className="truncate pr-2" title={files[id].name}>{files[id].name}</span>
          <button type="button" onClick={() => handleDeselectFile(id)}
            className="ml-2 text-red-500 hover:text-red-700 font-bold px-2 py-1 rounded-full hover:bg-red-100 transition-colors"
            aria-label={`Deselect ${label}`}>&#x2715;</button>
        </div>
      )}
      {fileErrors[id] && <p className="text-red-500 text-xs mt-1">{fileErrors[id]}</p>}
    </div>
  );

  const currentPreviewUrl = imagePreviews.jpgFile;
  const hasPreview = currentPreviewUrl || excelPreviewHtml;

  return (
    <div className={`flex flex-col md:flex-row w-full min-h-screen items-start p-3 sm:p-4 md:p-8 gap-6 ${hasPreview ? 'justify-between' : 'justify-center'}`}>
      {/* Upload Form */}
      <div className={`bg-white p-4 sm:p-6 shadow-lg rounded-lg transition-all duration-500 ease-in-out ${hasPreview ? 'w-full md:w-1/2 lg:w-2/5 xl:w-1/3' : 'w-full max-w-2xl'}`}>
        <h1 className="text-xl sm:text-2xl font-semibold text-gray-800 mb-6">Quality Check — File Upload</h1>
        <form onSubmit={handleSubmit}>
          {renderFileSection('jpgFile', 'Upload Drawing File', '.jpg,.jpeg', jpgFileRef)}
          {renderFileSection('excelFile', 'Upload QC Checklist', '.xls,.xlsx,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', excelFileRef)}
          <button type="submit"
            className="w-full bg-blue-600 hover:bg-blue-700 text-white font-semibold py-2 px-4 rounded-lg transition duration-300 ease-in-out mt-4 text-sm sm:text-base">
            Submit for Quality Check
          </button>
        </form>
      </div>

      {/* Preview Area */}
      {hasPreview && (
        <div className="w-full md:w-1/2 lg:w-3/5 xl:w-2/3 p-3 sm:p-6 bg-gray-50 rounded-lg shadow-lg flex flex-col items-center justify-center">
          {excelPreviewHtml ? (
            <div className="w-full flex flex-col items-center">
              <h2 className="text-base font-semibold text-gray-700 mb-4 text-center">Excel File Preview</h2>
              <div
                className="w-full overflow-auto border rounded bg-white shadow p-3"
                style={{ maxHeight: 'min(60vh, 450px)' }}
                dangerouslySetInnerHTML={{ __html: excelPreviewHtml }}
              />
            </div>
          ) : currentPreviewUrl ? (
            <div className="w-full flex flex-col items-center">
              <h2 className="text-base font-semibold text-gray-700 mb-4 text-center">JPG File Preview</h2>
              <div className="flex justify-center bg-white p-1 border rounded shadow">
                <img src={currentPreviewUrl} alt="JPG File Preview"
                  className="max-w-full object-contain" style={{ maxHeight: 'min(60vh, 450px)' }} />
              </div>
            </div>
          ) : null}
        </div>
      )}

      {/* Floating Inspect Button — icon-only on mobile, text visible on sm+ */}
      <button
        onClick={() => setIsChatOpen(prev => !prev)}
        className="fixed bottom-6 right-4 sm:right-6 bg-blue-600 hover:bg-blue-700 text-white font-semibold rounded-full shadow-xl transition-all duration-300 ease-in-out hover:scale-110 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-opacity-75 z-30 flex items-center px-3 sm:px-5 py-3"
        title={isChatOpen ? 'Close Inspect Drawing' : 'Open Inspect Drawing'}
      >
        <MagnifyingGlassIcon className="h-6 w-6 sm:mr-2" />
        <span className="hidden sm:inline">Inspect Drawing for Issues</span>
      </button>

      {isChatOpen && <MetadataChatWidget onClose={() => setIsChatOpen(false)} />}
    </div>
  );
}

export default QualityCheckPage;