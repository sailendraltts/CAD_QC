import React from 'react';
import { Link } from 'react-router-dom';

function Header() {
  return (
    <header className="bg-[#26045c] text-white p-3 sm:p-4 shadow-md">
      <nav className="container mx-auto flex justify-between items-center">
        <Link
          to="/"
          className="text-lg sm:text-2xl font-bold bg-gradient-to-r from-white to-[#00afda] text-transparent bg-clip-text leading-tight"
        >
          LTTS QC Agent for CAD Drawings
        </Link>
      </nav>
    </header>
  );
}

export default Header;