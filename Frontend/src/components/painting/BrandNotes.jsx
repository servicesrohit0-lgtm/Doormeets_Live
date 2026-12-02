import React from 'react';

/** Admin's description of the paint brand(s) on a quotation (saved on each priced room). Shown to the customer. */
const BrandNotes = ({ rooms }) => {
  const notes = new Map();
  (rooms || []).forEach((r) => {
    const { brandName, brandDescription } = r?.pricing || {};
    if (brandName && brandDescription) notes.set(brandDescription, brandName);
  });
  if (!notes.size) return null;
  return (
    <div className="space-y-1.5">
      <p className="text-xs font-bold text-dark-text">About your paint</p>
      {[...notes].map(([description, name]) => (
        <p key={description} className="text-xs text-gray-600 bg-white border border-border-color rounded-md px-3 py-2 whitespace-pre-line">
          <span className="font-bold text-dark-text">{name}: </span>{description}
        </p>
      ))}
    </div>
  );
};

export default BrandNotes;
