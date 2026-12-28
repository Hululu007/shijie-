package core

import (
	"slices"
	"testing"
)

func TestTagSearchCacheIncludesOtherCategoriesFromSameSource(t *testing.T) {
	first := LibraryDrama{Source: "hongguo", ID: "hongguo:first"}
	categorized := LibraryDrama{Source: "hongguo", ID: "hongguo:other"}
	foreign := LibraryDrama{Source: "other", ID: "other:item"}
	engine := &nativeEngine{catalogs: map[string][]LibraryDrama{
		"hongguo":              {first},
		"hongguo|comic_series": {first, categorized},
		"hongguo|short_play":   {categorized},
		"other|short_play":     {foreign},
	}}
	all := engine.readCatalogCache("hongguo", true).Items
	var ids []string
	for _, item := range all {
		ids = append(ids, item.ID)
	}
	if !slices.Equal(ids, []string{first.ID, categorized.ID}) {
		t.Fatalf("expected unique same-source items, got %v", ids)
	}
	if ordinary := engine.nativeCached("hongguo").Items; len(ordinary) != 1 || ordinary[0].ID != first.ID {
		t.Fatalf("ordinary catalog changed: %+v", ordinary)
	}
}
