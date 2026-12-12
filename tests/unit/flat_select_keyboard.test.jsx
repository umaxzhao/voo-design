import React, { useState } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import FlatSelect from "../../src/canvas/components/flat_select.jsx";

vi.mock("react", async (original) => {
  const actual = await original();
  return { ...actual, useState: vi.fn(actual.useState) };
});

function pressArrow(options, value, key) {
  const onChange = vi.fn();
  const event = { key, preventDefault: vi.fn() };
  function Probe() {
    // Start with the menu open and exercise the trigger's real key handler.
    useState.mockReturnValueOnce([true, vi.fn()]);
    const select = FlatSelect({ options, value, label: "Model", onChange });
    select.props.children[0].props.onKeyDown(event);
    return null;
  }
  renderToStaticMarkup(<Probe />);
  expect(event.preventDefault).toHaveBeenCalledOnce();
  return onChange.mock.calls;
}

const disabled = { value: "offline", label: "Offline", disabled: true };
const options = ["alpha", disabled, { ...disabled, value: "busy" }, "beta"];

describe("FlatSelect keyboard navigation", () => {
  it("jumps to enabled boundaries with Home and End without reselecting", () => {
    const list = [disabled, "alpha", "beta", { ...disabled, value: "busy" }];
    expect(pressArrow(list, "beta", "Home")).toEqual([["alpha"]]);
    expect(pressArrow(list, "alpha", "End")).toEqual([["beta"]]);
    expect(pressArrow(list, "beta", "End")).toEqual([]);
    expect(pressArrow([disabled], "", "Home")).toEqual([]);
  });

  it("skips consecutive disabled options in either direction", () => {
    expect(pressArrow(options, "alpha", "ArrowDown")).toEqual([["beta"]]);
    expect(pressArrow(options, "beta", "ArrowUp")).toEqual([["alpha"]]);
  });

  it("does not select disabled options at either boundary or when all are disabled", () => {
    expect(pressArrow([disabled, "beta"], "beta", "ArrowUp")).toEqual([]);
    expect(pressArrow(["alpha", disabled], "alpha", "ArrowDown")).toEqual([]);
    expect(pressArrow([disabled], "", "ArrowDown")).toEqual([]);
  });

  it("starts at the first enabled option when there is no selection", () => {
    expect(pressArrow([disabled, "beta"], "", "ArrowDown")).toEqual([["beta"]]);
    expect(pressArrow([disabled, "beta"], "", "ArrowUp")).toEqual([["beta"]]);
  });
});
