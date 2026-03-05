import React from 'react';
import { Outlet } from 'react-router-dom';
import Header from '../components/common/Header';

function MainLayout() {
  return (
    <div className="min-h-screen flex flex-col bg-gray-100">
      <Header />
      {/* Responsive padding: tight on phones, comfortable on larger screens */}
      <main className="flex-grow container mx-auto p-3 sm:p-6">
        <Outlet />
      </main>
      <footer className="bg-gray-800 text-white text-center p-4 mt-auto text-sm">
        <p>&copy; {new Date().getFullYear()} LTTS QC Agent. All rights reserved.</p>
      </footer>
    </div>
  );
}

export default MainLayout;