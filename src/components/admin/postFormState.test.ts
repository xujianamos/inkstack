import { describe, expect, it } from "vitest";
import { initialPostFormValues } from "./postFormState";

const defaultGradient = { from: "#667eea", to: "#764ba2" };

describe("initialPostFormValues", () => {
  it("returns a blank new-post form seeded with the default gradient", () => {
    expect(initialPostFormValues(null, defaultGradient)).toEqual({
      title: "",
      content: "",
      excerpt: "",
      gradientColors: { from: "#667eea", to: "#764ba2" },
      coverImage: "gradient:#667eea,#764ba2",
      tagIds: [],
      published: false,
      featured: false,
    });
  });

  it("falls back to the first palette gradient when no default is given", () => {
    const values = initialPostFormValues(null);

    expect(values.title).toBe("");
    expect(values.gradientColors).toEqual({ from: "#ff7e5f", to: "#feb47b" });
    expect(values.coverImage).toBe("gradient:#ff7e5f,#feb47b");
  });

  it("seeds the form from an existing post, including its gradient cover", () => {
    const values = initialPostFormValues(
      {
        title: "旧文章",
        content: "正文内容",
        excerpt: "摘要",
        coverImage: "gradient:#30CFD0,#330867",
        published: true,
        featured: true,
        tagIds: ["t1", "t2"],
      },
      defaultGradient,
    );

    expect(values).toEqual({
      title: "旧文章",
      content: "正文内容",
      excerpt: "摘要",
      gradientColors: { from: "#30cfd0", to: "#330867" },
      coverImage: "gradient:#30CFD0,#330867",
      tagIds: ["t1", "t2"],
      published: true,
      featured: true,
    });
  });

  it("keeps an uploaded image cover while the gradient falls back to the default", () => {
    const values = initialPostFormValues(
      {
        title: "图片封面文章",
        content: "正文内容",
        excerpt: "",
        coverImage: "https://example.com/cover.png",
        published: false,
        featured: false,
        tagIds: [],
      },
      defaultGradient,
    );

    expect(values.coverImage).toBe("https://example.com/cover.png");
    expect(values.gradientColors).toEqual(defaultGradient);
  });
});
