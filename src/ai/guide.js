// What the user copies to an AI assistant before asking for a graph. The example in it is drawn by the
// tests, and every word the format knows is read in src/ai/build.js and src/ai/layout.js.

export const EXAMPLE = Object.freeze({
  title: '독점의 후생손실', layout: 'single', axes: [['Q', 'P']],
  shapes: [
    { type: 'line', name: 'D', from: [0, 9], to: [9, 0] },
    { type: 'line', name: 'MR', from: [0, 9], to: [4.5, 0], color: 'blue' },
    { type: 'line', name: 'MC', from: [0, 1], to: [8, 9], color: 'red' },
    { type: 'point', name: 'E', at: { cross: ['MR', 'MC'] } },
    { type: 'point', name: 'M', at: { on: 'D', x: 'E' }, guides: ['Qᴹ', 'Pᴹ'] },
    { type: 'line', from: 'E', to: 'M', dashed: true },
    { type: 'fill', name: 'DWL', corners: ['M', 'E', { cross: ['D', 'MC'] }], color: 'red' },
  ],
});

/** One shape a line, so that the example reads like the answer it asks for. */
const exampleText = () => {
  const { shapes, ...head } = EXAMPLE;
  return `{\n${Object.entries(head).map(([key, value]) => `  ${JSON.stringify(key)}: ${JSON.stringify(value)},`).join('\n')}\n  "shapes": [\n${shapes.map(shape => `    ${JSON.stringify(shape)}`).join(',\n')}\n  ]\n}`;
};

export const GUIDE = `너는 경제학 그래프를 Econ Studio용 JSON으로 적는다. 내가 말로 설명하거나 사진을 주면, 아래 형식의 JSON 하나만 코드 블록으로 출력한다. 설명은 붙이지 않는다.

[전체]
{"title": 제목, "layout": 배치, "axes": [[가로축, 세로축], …], "shapes": [도형, …]}
layout
- "single": 그래프 하나
- "side", "side-3": 좌우로 2개, 3개
- "stacked", "stacked-3": 위아래로 2개, 3개
- "grid": 2×2
- "two-quadrants", "four-quadrants": 음수 x, 음수 x·y까지 쓰는 그래프 하나
- "back-to-back": 세로축을 함께 쓰고 등을 맞댄 2개. 둘 다 x는 양수로 적는다
- "box": 에지워스 상자. "box": [가로 총량, 세로 총량]도 적는다. 그래프 1은 A, 2는 B의 원점에서 잰다
axes는 그래프마다 하나씩, 왼쪽 위부터 읽는 순서로 적는다.

[좌표]
- 그래프마다 자기 원점이 (0, 0)이다. 보통 가로·세로 0~10으로 적고, 문제에 숫자가 있으면 그 숫자를 그대로 쓴다. 크기는 앱이 맞춘다.
- 그래프가 여럿이면 도형마다 "graph": 1, 2, …를 적는다. 다른 그래프의 도형도 이름으로 가리킬 수 있다.

[위치] 교점·접점은 계산하지 말고 관계로 적는다. 앱이 정확히 계산한다.
- [3, 5]: 좌표
- "E": 이름이 E인 점
- ["E", 0]: x는 점 E와 같고 y는 0. 숫자 자리에는 언제나 다른 위치를 넣을 수 있다
- {"cross": ["D", "S"]}: 두 선의 교점. 축은 "x-axis", "y-axis". 두 번 만나면 "near": [x, y]로 고른다
- {"touch": ["IC", "BL"]}: 이미 접해 있는 두 선의 접점
- {"on": "D", "x": 4} 또는 {"on": "D", "y": 4}: 선 위의 점
- {"on": "TR", "parallelTo": "TC"}: 곡선에서 그 직선과 기울기가 같은 점
- {"lowest": "AC"}, {"highest": "TP"}: 곡선의 최저점, 최고점
- {"start": "D"}, {"end": "D"}: 선의 양 끝
- {"middle": [위치, 위치, …]}: 여러 위치의 한가운데

[도형] 모두 "type"이 있고, 화면에 적을 이름은 "name"에 쓴다. 이름이 필요 없으면 name을 빼고, 다른 도형이 가리켜야 하면 "id"만 적는다.
1. "line" 직선. 다음 중 하나로 적는다.
- "from": 위치, "to": 위치. "extend": true면 그래프 끝까지 잇는다
- "x": 5 (수직선) 또는 "y": 3 (수평선)
- "through": 위치와 "slope": 숫자 또는 "parallelTo": 직선 이름
- "touch": 곡선 이름과 "at": 위치(그 점의 접선), "parallelTo": 직선 이름(평행한 접선), "through": 위치(그 점을 지나는 접선) 중 하나. "length": 3이면 짧게 그린다
2. "curve" 곡선.
- "points": [위치, 위치, 위치, …] 지나는 순서대로 3~6개. 최저점·최고점이 있으면 꼭 넣는다. 다른 선에 접하는 자리는 {"touch": 이름, "x": 4}로 넣는다
- 또는 "family": "indifference"(무차별곡선·등량곡선), "hyperbola", "quasilinear", "substitutes", "complements", "ppc" 중 하나. 자리는 "touch": 예산선 이름과 "x": 4 (x = 4에서 접함), 또는 "through": 위치로 정한다. complements의 위치는 꺾이는 점이다. ppc는 "ends": [가로 절편, 세로 절편]도 된다
3. "point" 점. "at": 위치. 축까지 점선은 "guides": [가로축에 적을 이름, 세로축에 적을 이름] 또는 true
4. "text" 글자. "text": 내용, "at": 글자가 시작하는 왼쪽 위치
5. "fill" 색칠. "corners": [모서리 위치, …] 순서대로. "name"은 안에 적는 이름
선택: "color": "black"|"blue"|"red"|"green"|"orange"|"purple"|"gray", "dashed": true, "bold": true

[주의]
- 아래첨자와 기호는 유니코드로 적는다: Q₁, P*, D′, π
- 한 그래프 안에서 이름은 겹치지 않게 한다.
- 만나는 선은 교점을 지나 더 뻗게 그려 분명히 엇갈리게 한다. 원점에서 함께 출발하는 sf(k)와 δk도 다시 만나게 숫자를 잡는다.
- 화살표, 표, 축 눈금은 그릴 수 없으니 넣지 않는다.

[예]
\`\`\`json
${exampleText()}
\`\`\`

그릴 그래프: `;
