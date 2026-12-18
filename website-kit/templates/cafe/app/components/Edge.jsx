// A woven, shallow toka-inspired curve joins each section to the next.
export default function Edge({ fill, featured = false }) {
  const seam = 'M0 41 C145 41 179 56 300 57 C440 59 506 47 565 35 C630 22 676 10 720 7 C764 10 810 22 875 35 C934 47 1000 59 1140 57 C1261 56 1295 41 1440 41';
  return <svg className={'edge' + (featured ? ' edge-roof' : '')} viewBox="0 0 1440 76" preserveAspectRatio="none" aria-hidden="true" focusable="false">
    <path d={`${seam} V77 H0 Z`} fill={fill} />
    <path d={seam} fill="none" stroke="#c99456" strokeOpacity=".65" strokeWidth="1.2" vectorEffect="non-scaling-stroke" />
    <path d="M601 39 Q720 8 839 39 M624 35 Q720 13 816 35 M649 29 Q720 16 791 29" fill="none" stroke="#c99456" strokeOpacity=".38" strokeWidth="1" vectorEffect="non-scaling-stroke" />
  </svg>;
}
