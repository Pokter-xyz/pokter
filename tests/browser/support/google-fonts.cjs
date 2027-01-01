/*
 * What Google Fonts would answer while a test builds the app, in the shape
 * Next's NEXT_FONT_GOOGLE_MOCKED_RESPONSES expects: an address to its CSS.
 * The face is one the repository already holds, so the page has a real font
 * to load. A font added to a page needs its address here.
 */
const FILE = `${__dirname}/../../../src/app/fonts/instrument-sans.woff2`;
const face = (family, style) => `/* latin */
@font-face {
  font-family: '${family}';
  font-style: ${style};
  font-weight: 400;
  font-display: swap;
  src: url(${FILE}) format('woff2');
}
`;

module.exports = {
  'https://fonts.googleapis.com/css2?family=Instrument+Serif:ital,wght@0,400;1,400&display=swap': face('Instrument Serif', 'normal') + face('Instrument Serif', 'italic'),
};
