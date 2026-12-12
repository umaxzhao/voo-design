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
  it("moves option focus across disabled entries without committing a selection", () => {
    const onChange = vi.fn();
    const setOpen = vi.fn();
    let menu;
    function Probe() {
      useState.mockReturnValueOnce([true, setOpen]);
      menu = FlatSelect({ options, value: "alpha", label: "Model", onChange }).props.children[1];
      return null;
    }
    renderToStaticMarkup(<Probe />);
    const items = React.Children.toArray(menu.props.children).map(({ props }) => ({
      disabled: props.disabled,
      focus: vi.fn(),
    }));
    const currentTarget = { querySelectorAll: () => items };
    const press = (key, target) => {
      const preventDefault = vi.fn();
      const stopPropagation = vi.fn();
      menu.props.onKeyDown({ key, target, currentTarget, preventDefault, stopPropagation });
      expect(preventDefault).toHaveBeenCalledOnce();
      expect(stopPropagation).toHaveBeenCalledOnce();
    };
    press("ArrowDown", items[0]);
    expect(items[3].focus).toHaveBeenCalledOnce();
    press("ArrowUp", items[3]);
    expect(items[0].focus).toHaveBeenCalledOnce();
    press("ArrowUp", items[0]);
    expect(items[3].focus).toHaveBeenCalledOnce();
    expect(onChange).not.toHaveBeenCalled();
    expect(setOpen).not.toHaveBeenCalled();
  });

  it("returns focus to the trigger when an option is activated", () => {
    const focus = vi.fn();
    const setOpen = vi.fn();
    const onChange = vi.fn();
    function Probe() {
      useState.mockReturnValueOnce([true, setOpen]);
      const select = FlatSelect({ options, value: "alpha", label: "Model", onChange });
      const [trigger, menu] = select.props.children;
      trigger.ref.current = { focus };
      const items = React.Children.toArray(menu.props.children);
      items.find((item) => item.key.endsWith("beta")).props.onClick();
      return null;
    }
    renderToStaticMarkup(<Probe />);
    expect(onChange).toHaveBeenCalledWith("beta");
    expect(setOpen).toHaveBeenCalledWith(false);
    expect(focus).toHaveBeenCalledOnce();
  });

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
