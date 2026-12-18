import test from "node:test";
import assert from "node:assert/strict";
import { parseEduVisual } from "./eduVisual";

test("parse un graphique natif avec des axes et une courbe bornée", () => {
  const visual = parseEduVisual(
    "educi-graph",
    JSON.stringify({
      title: "Position en fonction du temps",
      xAxis: { label: "Temps", unit: "s", min: 0, max: 2 },
      yAxis: { label: "Position", unit: "m", min: 0, max: 4 },
      series: [{ label: "x(t)", points: [{ x: 0, y: 0 }, { x: 1, y: 2 }, { x: 2, y: 4 }] }],
    })
  );

  assert.equal(visual?.kind, "graph");
  if (visual?.kind === "graph") assert.equal(visual.spec.series[0].points.length, 3);
});

test("rejette un graphique dont les points sortent des axes annoncés", () => {
  const visual = parseEduVisual(
    "educi-graph",
    JSON.stringify({
      xAxis: { label: "t", min: 0, max: 1 },
      yAxis: { label: "v", min: 0, max: 1 },
      series: [{ label: "v(t)", points: [{ x: 0, y: 0 }, { x: 2, y: 1 }] }],
    })
  );

  assert.equal(visual, null);
});

test("parse un schéma vectoriel et rejette les attributs SVG arbitraires", () => {
  const diagram = parseEduVisual(
    "educi-diagram",
    JSON.stringify({
      title: "Forces sur un objet",
      elements: [{ kind: "arrow", x1: 50, y1: 50, x2: 50, y2: 90, label: "P", color: "blue" }],
    })
  );
  const injection = parseEduVisual(
    "educi-diagram",
    JSON.stringify({
      title: "Schéma",
      elements: [{ kind: "point", x: 50, y: 50, label: "O", onload: "alert(1)" }],
    })
  );

  assert.equal(diagram?.kind, "diagram");
  assert.equal(injection, null);
});

test("parse les composants de circuit pris en charge et refuse les symboles inconnus", () => {
  const circuit = parseEduVisual(
    "educi-diagram",
    JSON.stringify({
      title: "Circuit simple",
      elements: [
        { kind: "component", symbol: "cell", x1: 10, y1: 50, x2: 35, y2: 50, label: "G" },
        { kind: "component", symbol: "resistor", x1: 65, y1: 50, x2: 90, y2: 50, label: "R" },
        { kind: "line", x1: 35, y1: 50, x2: 65, y2: 50 },
      ],
    })
  );
  const unsupported = parseEduVisual(
    "educi-diagram",
    JSON.stringify({
      elements: [{ kind: "component", symbol: "transistor", x1: 10, y1: 50, x2: 40, y2: 50 }],
    })
  );

  assert.equal(circuit?.kind, "diagram");
  assert.equal(unsupported, null);
});

test("normalise les kind directs générés par le modèle pour les circuits", () => {
  const circuit = parseEduVisual(
    "educi-diagram",
    JSON.stringify({
      title: "Circuit série",
      elements: [
        { kind: "cell", x1: 10, y1: 30, x2: 10, y2: 50, label: "Pile E" },
        { kind: "switch", x1: 30, y1: 80, x2: 50, y2: 80, label: "K (fermé)" },
        { kind: "lamp", x1: 60, y1: 80, x2: 80, y2: 80, label: "Lampe L" },
        { kind: "resistor", x1: 90, y1: 30, x2: 90, y2: 50, label: "R" },
      ],
    })
  );

  assert.equal(circuit?.kind, "diagram");
  if (circuit?.kind === "diagram") {
    assert.deepEqual(
      circuit.spec.elements.map((element) => element.kind === "component" ? element.symbol : element.kind),
      ["cell", "switch", "lamp", "resistor"]
    );
    assert.equal(circuit.spec.elements[1].kind, "component");
    if (circuit.spec.elements[1].kind === "component") assert.equal(circuit.spec.elements[1].closed, true);
  }
});
