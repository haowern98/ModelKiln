// Reads the real MIJLENS1 asset when its path is supplied.
//
// This never downloads or copies the asset: it validates the pinned identity,
// opens the manifest, reports its shape, and reads exactly one layer to prove
// one-matrix residency works on the real 433 MB file.
#include "jacobian_lens.h"

#include <iostream>
#include <stdexcept>
#include <string>

int main(int argc, char ** argv) {
    if (argc != 2) {
        std::cerr << "usage: jacobian_real_asset <asset.mijlens>\n";
        return 2;
    }
    try {
        const auto asset = jacobian::JacobianAsset::open(argv[1]);
        std::cout << "dimension=" << asset.dimension()
                  << " matrices=" << asset.matrices().size()
                  << " fileBytes=" << asset.file_bytes()
                  << " sourceModel=" << asset.source_model() << '\n';
        const auto & first = asset.matrices().front();
        const auto & last = asset.matrices().back();
        std::cout << "layers " << first.layer << ".." << last.layer << '\n';
        // Read one layer: two bytes per element, so peak expansion is the FP32
        // matrix alone, never the whole asset.
        const auto values = asset.read_layer(first.layer);
        std::cout << "layer " << first.layer << " values=" << values.size() << '\n';
        double sum = 0.0;
        bool finite = true;
        for (float value : values) {
            sum += value;
            if (value != value || value == static_cast<float>(1e40) || value == static_cast<float>(-1e40))
                finite = false;
        }
        if (!finite || values.empty()) throw std::runtime_error("ASSET_LAYER_INVALID");
        std::cout << "finite=1 mean=" << (sum / static_cast<double>(values.size())) << '\n';
        return 0;
    } catch (const std::exception & error) {
        std::cerr << error.what() << '\n';
        return 1;
    }
}
