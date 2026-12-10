import { describe, expect, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  DesktopStudio,
  Icon,
  Input,
  Pressable,
  Shell,
  Surface,
  Text,
  View,
  normalizeAnchor,
  surfaceLayoutStyle,
} from "./index.ts";

describe("@react-shell/web primitives", () => {
  test("Shell renders web platform root", () => {
    const html = renderToStaticMarkup(
      createElement(Shell, null, createElement(View, null, "hello")),
    );
    expect(html).toContain('data-platform="web"');
    expect(html).toContain("data-shell-root");
    expect(html).toContain("data-shell-view");
  });

  test("Surface maps layer to z-index and anchors top bar", () => {
    const html = renderToStaticMarkup(
      createElement(
        Shell,
        null,
        createElement(
          Surface,
          { layer: "bottom", anchor: ["top", "left", "right"], height: 48 },
          createElement(Text, null, "Status"),
        ),
      ),
    );
    expect(html).toContain('data-layer="bottom"');
    expect(html).toContain("z-index:10");
    expect(html).toContain("width:100%");
    expect(html).toContain("top:0%");
  });

  test("Surface top-right stack positions with margin", () => {
    const html = renderToStaticMarkup(
      createElement(
        Shell,
        null,
        createElement(
          Surface,
          {
            layer: "top",
            anchor: ["top", "right"],
            width: 360,
            height: 120,
            margin: { top: 16, right: 16 },
          },
          createElement(Text, null, "Notification"),
        ),
      ),
    );
    expect(html).toContain('data-layer="top"');
    expect(html).toContain("z-index:50");
    expect(html).toContain("right:");
    expect(html).toContain("width:18.75%");
  });

  test("Surface without anchor centers overlay modal", () => {
    const html = renderToStaticMarkup(
      createElement(
        Shell,
        null,
        createElement(
          Surface,
          { layer: "overlay", width: 480, height: 320 },
          createElement(Text, null, "Modal"),
        ),
      ),
    );
    expect(html).toContain('data-layer="overlay"');
    expect(html).toContain("z-index:100");
    expect(html).toContain("translate(-50%, -50%)");
    expect(html).toContain("data-shell-surface-backdrop");
  });

  test("View and Text render style payload", () => {
    const html = renderToStaticMarkup(
      createElement(
        Shell,
        null,
        createElement(
          View,
          { style: { padding: 12, backgroundColor: "rgba(0,0,0,0.2)" } },
          createElement(Text, { style: { color: "#fff", fontSize: 14 } }, "Label"),
        ),
      ),
    );
    expect(html).toContain("data-shell-text");
    expect(html).toContain("padding");
  });

  test("Pressable and Input render interactive elements", () => {
    const html = renderToStaticMarkup(
      createElement(
        Shell,
        null,
        createElement(
          Pressable,
          { onPress: () => {}, className: "btn" },
          createElement(Text, null, "Go"),
        ),
        createElement(Input, {
          value: "query",
          onChangeText: () => {},
          placeholder: "Search",
        }),
      ),
    );
    expect(html).toContain("data-shell-pressable");
    expect(html).toContain('class="btn"');
    expect(html).toContain("data-shell-input");
    expect(html).toContain('value="query"');
  });

  test("Icon renders named glyph svg", () => {
    const html = renderToStaticMarkup(
      createElement(Icon, { name: "wifi", size: 18, color: "#38bdf8" }),
    );
    expect(html).toContain('data-shell-icon="wifi"');
    expect(html).toContain('width="18"');
    expect(html).toContain('height="18"');
  });

  test("DesktopStudio renders viewport, wallpaper and HUD badge", () => {
    const html = renderToStaticMarkup(
      createElement(
        DesktopStudio,
        { inspectorEnabled: true, hudCollapsed: false },
        createElement(Surface, { layer: "background" }, createElement(View)),
      ),
    );
    expect(html).toContain("data-desktop-studio");
    expect(html).toContain("data-desktop-viewport");
    expect(html).toContain("data-desktop-wallpaper");
    expect(html).toContain("data-platform-badge");
    expect(html).toContain("Web Preview");
    expect(html).toContain("data-inspector-toggle");
    expect(html).toContain("aspect-ratio:16 / 9");
  });
});

describe("surface layout helpers", () => {
  test("normalizeAnchor accepts array and object forms", () => {
    expect([...normalizeAnchor(["top", "right"])]).toEqual(["top", "right"]);
    expect([...normalizeAnchor({ bottom: true, left: true })]).toEqual([
      "bottom",
      "left",
    ]);
  });

  test("surfaceLayoutStyle applies exclusive zone for bottom dock", () => {
    const style = surfaceLayoutStyle(
      {
        layer: "bottom",
        anchor: ["bottom", "left", "right"],
        exclusiveZone: 54,
      },
      1920,
      1080,
    );
    expect(style.zIndex).toBe(10);
    expect(style.height).toBe(`${(54 / 1080) * 100}%`);
    expect(style.width).toBe("100%");
  });
});