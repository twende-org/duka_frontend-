import "@testing-library/jest-dom/vitest";

// jsdom ships no layout engine, so a scroll request from a real control throws here.
Element.prototype.scrollIntoView = () => {};
